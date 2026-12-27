/**
 * BingoRoomDO — SQLite-backed Cloudflare Durable Object (1 DO per Room).
 * Supports custom profile photos, in-room live settings changes across rounds,
 * smooth 3-stage pacing (1.2s cage spin -> 5s board review pause -> 1.8s roulette),
 * relaxed turn timers (default unlimited / 30s / 45s / 60s), strict drawn-only locks,
 * shared Bingo board verification, and persistent Thai/English Web Vocabulary CRUD.
 */

import { DurableObject } from 'cloudflare:workers';
import { generateMathProblem } from './mathGen.js';
import { sample75WordsFromTab, buildFallbackTabs } from './sheets.js';

export const AVATARS = ['👦', '👧', '🦊', '🐱', '🐶', '🐼', '🐰', '🦁', '🐸', '🤖', '🦄', '🐨'];

const WIN_LINES = [
  [0, 1, 2, 3, 4], [5, 6, 7, 8, 9], [10, 11, 12, 13, 14], [15, 16, 17, 18, 19], [20, 21, 22, 23, 24],
  [0, 5, 10, 15, 20], [1, 6, 11, 16, 21], [2, 7, 12, 17, 22], [3, 8, 13, 18, 23], [4, 9, 14, 19, 24],
  [0, 6, 12, 18, 24], [4, 8, 12, 16, 20],
];

const STANDARD_LINE_NAMES = [
  'แนวนอน แถว 1', 'แนวนอน แถว 2', 'แนวนอน แถว 3', 'แนวนอน แถว 4', 'แนวนอน แถว 5',
  'แนวตั้ง แถว B', 'แนวตั้ง แถว I', 'แนวตั้ง แถว N', 'แนวตั้ง แถว G', 'แนวตั้ง แถว O',
  'แนวทแยง ↘', 'แนวทแยง ↙',
];

const EXTRA_PATTERN_PRESETS = {
  corners: { id: 'corners', name: '🔲 4 มุม', cells: [0, 4, 20, 24] },
  diamond: { id: 'diamond', name: '🔷 รูปเพชร', cells: [2, 10, 14, 22] },
  plus: { id: 'plus', name: '➕ เครื่องหมายบวก (+)', cells: [2, 7, 10, 11, 12, 13, 14, 17, 22] },
  big_x: { id: 'big_x', name: '❌ กากบาทใหญ่ (X)', cells: [0, 4, 6, 8, 12, 16, 18, 20, 24] },
  frame: {
    id: 'frame',
    name: '⬜ กรอบรอบนอก',
    cells: [0, 1, 2, 3, 4, 5, 9, 10, 14, 15, 19, 20, 21, 22, 23, 24],
  },
};

const ROLL_SPIN_MS = 1200;
const REVEAL_PAUSE_MS = 8000;
const ROULETTE_MS_MULTI = 1800;
const ROULETTE_MS_SOLO = 600;
const ASSIST_WAIT_MS = 30000;
const HOST_GRACE_MS = 30000;

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function generateId() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function createNumberPool() {
  const pool = [];
  for (let n = 1; n <= 75; n++) {
    pool.push({ id: String(n), label: String(n), hint: '', value: n });
  }
  return pool;
}

function cleanNickname(name) {
  const trimmed = String(name || '').trim().slice(0, 18);
  return trimmed || `ผู้เล่น ${Math.floor(10 + Math.random() * 89)}`;
}

function sanitizeAvatarImage(img) {
  if (typeof img !== 'string') return null;
  const trimmed = img.trim();
  if (!trimmed || trimmed.length > 48000) return null;
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return null;
  return trimmed;
}

function createEmptyBoard(freeCenter) {
  const arr = new Array(25).fill(null);
  if (freeCenter) arr[12] = 'FREE';
  return arr;
}

function generateAutoBoard(pool, freeCenter, existingBoard = null) {
  const board = existingBoard ? [...existingBoard] : createEmptyBoard(freeCenter);
  if (freeCenter) board[12] = 'FREE';
  else if (board[12] === 'FREE') board[12] = null;

  const used = new Set(board.filter((id) => id && id !== 'FREE'));
  const available = shuffle(pool.map((item) => item.id).filter((id) => !used.has(id)));
  let cursor = 0;
  for (let i = 0; i < 25; i++) {
    if (freeCenter && i === 12) continue;
    if (!board[i] || board[i] === 'FREE') board[i] = available[cursor++];
  }
  return board;
}

function sanitizeExtraPatterns(raw) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((id) => typeof id === 'string' && EXTRA_PATTERN_PRESETS[id]))];
}

function sanitizeCustomPatterns(raw) {
  if (!Array.isArray(raw)) return [];
  const clean = [];
  for (let i = 0; i < raw.length && clean.length < 6; i++) {
    const p = raw[i];
    if (!p || !Array.isArray(p.cells)) continue;
    const cells = [
      ...new Set(p.cells.filter((n) => Number.isInteger(n) && n >= 0 && n < 25)),
    ].sort((a, b) => a - b);
    if (cells.length < 3) continue;
    const name = String(p.name || '').trim().slice(0, 24) || `สูตรพิเศษ ${clean.length + 1}`;
    const id =
      typeof p.id === 'string' && p.id.trim() ? p.id.trim().slice(0, 24) : `custom_${clean.length + 1}`;
    clean.push({ id, name, cells });
  }
  return clean;
}

function getActiveWinPatterns(settings) {
  const list = WIN_LINES.map((cells, idx) => ({
    id: `std_${idx}`,
    name: STANDARD_LINE_NAMES[idx],
    cells,
    isStandard: true,
  }));
  for (const presetId of settings?.extraPatterns || []) {
    const preset = EXTRA_PATTERN_PRESETS[presetId];
    if (preset) {
      list.push({ id: preset.id, name: preset.name, cells: preset.cells, isStandard: false });
    }
  }
  for (const cp of settings?.customPatterns || []) {
    list.push({ id: cp.id, name: `⭐ ${cp.name}`, cells: cp.cells, isStandard: false });
  }
  return list;
}

function sanitizeSettings(raw = {}) {
  const mode = typeof raw.mode === 'string' && raw.mode.trim() ? raw.mode.trim() : 'numbers';
  const mathDifficulty = raw.mathDifficulty === 'easy' ? 'easy' : 'all';
  const mathShowAnswerInHistory = Boolean(raw.mathShowAnswerInHistory);
  const freeCenter = raw.freeCenter !== undefined ? Boolean(raw.freeCenter) : true;
  const turnMode = raw.turnMode === 'random' ? 'random' : 'fair';
  const allowedTimers = [0, 30, 45, 60];
  const parsedTimer = raw.turnSeconds === undefined ? 0 : Number(raw.turnSeconds);
  const turnSeconds = allowedTimers.includes(parsedTimer) ? parsedTimer : 0;
  const showEnglishHints = Boolean(raw.showEnglishHints);
  const customSheetId =
    typeof raw.customSheetId === 'string' && raw.customSheetId.trim() ? raw.customSheetId.trim() : null;
  const extraPatterns = sanitizeExtraPatterns(raw.extraPatterns);
  const customPatterns = sanitizeCustomPatterns(raw.customPatterns);

  return {
    mode,
    mathDifficulty,
    mathShowAnswerInHistory,
    freeCenter,
    turnMode,
    turnSeconds,
    showEnglishHints,
    customSheetId,
    extraPatterns,
    customPatterns,
  };
}

export class BingoRoomDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          data TEXT NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS vocab_tabs (
          tab_name TEXT PRIMARY KEY,
          items_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);
      this.loadRoom();
    });
  }

  // =========================================================================
  // PERSISTENT VOCABULARY BANK RPC METHODS (used on '__VOCAB_STORE__' DO)
  // =========================================================================
  ensureVocabSeeded() {
    const existing = this.ctx.storage.sql.exec('SELECT tab_name FROM vocab_tabs').toArray();
    if (existing.length > 0) return;
    const defaults = buildFallbackTabs();
    const now = Date.now();
    for (const [tabName, items] of Object.entries(defaults)) {
      this.ctx.storage.sql.exec(
        'INSERT OR IGNORE INTO vocab_tabs (tab_name, items_json, updated_at) VALUES (?, ?, ?)',
        tabName,
        JSON.stringify(items),
        now
      );
    }
  }

  getVocabTabsMeta() {
    this.ensureVocabSeeded();
    const rows = this.ctx.storage.sql
      .exec('SELECT tab_name, items_json, updated_at FROM vocab_tabs ORDER BY rowid ASC')
      .toArray();
    return rows.map((r) => {
      const items = JSON.parse(r.items_json);
      return {
        id: `sheet:${r.tab_name}`,
        tabName: r.tab_name,
        label: r.tab_name,
        count: items.length,
        ready: items.length >= 75,
        updatedAt: r.updated_at,
      };
    });
  }

  getVocabTab(tabName) {
    this.ensureVocabSeeded();
    const target = String(tabName || 'ภาษาไทย').trim();
    const rows = this.ctx.storage.sql
      .exec('SELECT tab_name, items_json, updated_at FROM vocab_tabs WHERE tab_name = ?', target)
      .toArray();
    if (rows.length === 0) throw new Error(`ไม่พบหมวดคำศัพท์ "${target}"`);
    const items = JSON.parse(rows[0].items_json);
    return {
      tabName: rows[0].tab_name,
      items,
      count: items.length,
      tabs: this.getVocabTabsMeta(),
    };
  }

  addVocabWord({ tabName, word, hint }) {
    this.ensureVocabSeeded();
    const target = String(tabName || 'ภาษาไทย').trim();
    const cleanWord = String(word || '').trim().slice(0, 40);
    const cleanHint = String(hint || '').trim().slice(0, 40);
    if (!cleanWord) throw new Error('กรุณากรอกคำศัพท์ก่อนกดเพิ่ม');

    const data = this.getVocabTab(target);
    const items = [...data.items];
    if (items.some((i) => i.word.toLowerCase() === cleanWord.toLowerCase())) {
      throw new Error(`มีคำศัพท์ "${cleanWord}" อยู่ในหมวด ${target} แล้ว`);
    }

    items.unshift({ word: cleanWord, hint: cleanHint });
    this.ctx.storage.sql.exec(
      'UPDATE vocab_tabs SET items_json = ?, updated_at = ? WHERE tab_name = ?',
      JSON.stringify(items),
      Date.now(),
      target
    );
    return { tabName: target, items, count: items.length, tabs: this.getVocabTabsMeta() };
  }

  updateVocabWord({ tabName, oldWord, word, hint }) {
    this.ensureVocabSeeded();
    const target = String(tabName || 'ภาษาไทย').trim();
    const prev = String(oldWord || '').trim();
    const cleanWord = String(word || '').trim().slice(0, 40);
    const cleanHint = String(hint || '').trim().slice(0, 40);
    if (!cleanWord) throw new Error('คำศัพท์ห้ามเว้นว่าง');

    const data = this.getVocabTab(target);
    const items = [...data.items];
    const idx = items.findIndex((i) => i.word === prev);
    if (idx === -1) throw new Error(`ไม่พบคำศัพท์ "${prev}"`);
    if (items.some((i, k) => k !== idx && i.word.toLowerCase() === cleanWord.toLowerCase())) {
      throw new Error(`มีคำศัพท์ "${cleanWord}" อยู่แล้ว ห้ามซ้ำกัน`);
    }

    items[idx] = { word: cleanWord, hint: cleanHint };
    this.ctx.storage.sql.exec(
      'UPDATE vocab_tabs SET items_json = ?, updated_at = ? WHERE tab_name = ?',
      JSON.stringify(items),
      Date.now(),
      target
    );
    return { tabName: target, items, count: items.length, tabs: this.getVocabTabsMeta() };
  }

  deleteVocabWord({ tabName, word }) {
    this.ensureVocabSeeded();
    const target = String(tabName || 'ภาษาไทย').trim();
    const cleanWord = String(word || '').trim();
    const data = this.getVocabTab(target);
    const items = data.items.filter((i) => i.word !== cleanWord);
    if (items.length === data.items.length) throw new Error(`ไม่พบคำศัพท์ "${cleanWord}"`);
    this.ctx.storage.sql.exec(
      'UPDATE vocab_tabs SET items_json = ?, updated_at = ? WHERE tab_name = ?',
      JSON.stringify(items),
      Date.now(),
      target
    );
    return { tabName: target, items, count: items.length, tabs: this.getVocabTabsMeta() };
  }

  sampleVocab75(tabName) {
    const data = this.getVocabTab(tabName);
    if (data.items.length < 75) {
      throw new Error(`หมวด "${tabName}" มีคำศัพท์เพียง ${data.items.length} คำ (ต้องมีอย่างน้อย 75 คำ)`);
    }
    return shuffle(data.items)
      .slice(0, 75)
      .map((item, idx) => ({
        id: `w_${idx}_${item.word}`,
        label: item.word,
        hint: item.hint || '',
        value: item.word,
      }));
  }

  loadRoom() {
    const rows = this.ctx.storage.sql.exec('SELECT data FROM room_state WHERE id = 1').toArray();
    if (rows.length > 0) this.room = JSON.parse(rows[0].data);
  }

  saveRoom() {
    if (!this.room) return;
    this.room.updatedAt = Date.now();
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO room_state (id, data) VALUES (1, ?)',
      JSON.stringify(this.room)
    );
  }

  async buildPool(mode, customSheetId) {
    if (mode === 'numbers' || mode === 'math') return createNumberPool();
    if (mode.startsWith('sheet:')) {
      const tabName = mode.slice(6);
      if (!customSheetId && this.env?.BINGO_ROOM) {
        try {
          return await this.env.BINGO_ROOM.getByName('__VOCAB_STORE__').sampleVocab75(tabName);
        } catch {
          // Fall back to Google Sheets if tab isn't in built-in store
        }
      }
      return await sample75WordsFromTab(tabName, customSheetId);
    }
    throw new Error('โหมดการเล่นไม่ถูกต้อง');
  }

  async initRoom(code, { name, avatar, avatarImage, settings }) {
    const cleanSettings = sanitizeSettings(settings);
    const pool = await this.buildPool(cleanSettings.mode, cleanSettings.customSheetId);
    const playerId = generateId();
    const player = {
      id: playerId,
      name: cleanNickname(name),
      avatar: avatar || AVATARS[0],
      avatarImage: sanitizeAvatarImage(avatarImage),
      connected: true,
      ready: false,
      board: createEmptyBoard(cleanSettings.freeCenter),
      markedIndices: cleanSettings.freeCenter ? [12] : [],
      joinedAt: Date.now(),
    };

    this.room = {
      code,
      hostId: playerId,
      creatorId: playerId,
      hostDisconnectedAt: null,
      phase: 'setup',
      settings: cleanSettings,
      pool,
      drawDeck: [],
      drawnIds: [],
      history: [],
      lastMathOp: null,
      players: { [playerId]: player },
      turnBag: [],
      turnState: 'idle', // 'idle' | 'selecting' | 'waiting_roll' | 'rolling' | 'revealing'
      currentRollerId: null,
      turnReadyAt: null,
      turnDeadlineAt: null,
      revealEndsAt: null,
      pendingRollByName: null,
      pendingAlarmAction: null,
      winner: null,
      roundNumber: 1,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.saveRoom();
    await this.ctx.storage.deleteAlarm();
    return { code, playerId, room: this.serializeRoom(playerId) };
  }

  async joinRoom({ name, avatar, avatarImage }) {
    if (!this.room) throw new Error('ไม่พบห้องรหัสนี้ กรุณาตรวจสอบรหัสห้องอีกครั้ง');
    const existingPlayers = Object.values(this.room.players);
    const usedAvatars = new Set(existingPlayers.map((p) => p.avatar));
    const pickedAvatar =
      avatar || AVATARS.find((a) => !usedAvatars.has(a)) || AVATARS[existingPlayers.length % AVATARS.length];
    const playerId = generateId();

    const player = {
      id: playerId,
      name: cleanNickname(name),
      avatar: pickedAvatar,
      avatarImage: sanitizeAvatarImage(avatarImage),
      connected: true,
      ready: false,
      board: createEmptyBoard(this.room.settings.freeCenter),
      markedIndices: this.room.settings.freeCenter ? [12] : [],
      joinedAt: Date.now(),
    };

    if (this.room.phase === 'playing') {
      player.board = generateAutoBoard(this.room.pool, this.room.settings.freeCenter);
      player.ready = true;
    }

    this.room.players[playerId] = player;
    this.saveRoom();

    this.broadcastRoomState({
      type: 'toast',
      level: 'info',
      message: `${player.name} เข้าห้องมาแล้ว!`,
    });
    return { code: this.room.code, playerId, room: this.serializeRoom(playerId) };
  }

  reclaimHostIfEligible(playerId) {
    if (!this.room) return false;
    if (this.room.hostId === playerId) {
      this.room.hostDisconnectedAt = null;
      if (this.room.pendingAlarmAction === 'transfer_host_grace') {
        this.room.pendingAlarmAction = null;
      }
      return false;
    }
    const currentHost = this.room.players[this.room.hostId];
    const isOriginalCreator = Boolean(this.room.creatorId && this.room.creatorId === playerId);
    const hostGonePastGrace =
      !currentHost ||
      (!currentHost.connected &&
        (!this.room.hostDisconnectedAt || Date.now() - this.room.hostDisconnectedAt >= HOST_GRACE_MS));

    if (isOriginalCreator || hostGonePastGrace) {
      this.room.hostId = playerId;
      this.room.hostDisconnectedAt = null;
      if (this.room.pendingAlarmAction === 'transfer_host_grace') {
        this.room.pendingAlarmAction = null;
      }
      return isOriginalCreator;
    }
    return false;
  }

  checkHostGraceTimeout() {
    if (!this.room || !this.room.hostDisconnectedAt) return false;
    const currentHost = this.room.players[this.room.hostId];
    if (currentHost?.connected) {
      this.room.hostDisconnectedAt = null;
      return false;
    }
    if (Date.now() - this.room.hostDisconnectedAt < HOST_GRACE_MS) return false;
    const connected = this.getConnectedPlayers();
    if (connected.length === 0) return false;
    this.room.hostId = connected[0].id;
    this.room.hostDisconnectedAt = null;
    this.saveRoom();
    this.broadcastRoomState({
      type: 'toast',
      level: 'info',
      message: `👑 โอนสิทธิ์หัวหน้าห้องชั่วคราวให้ ${connected[0].name} แล้ว`,
    });
    return true;
  }

  async resumePlayer(playerId) {
    if (!this.room || !playerId || !this.room.players[playerId]) {
      throw new Error('ไม่พบข้อมูลห้องหรือผู้เล่นเดิมแล้ว');
    }
    const player = this.room.players[playerId];
    const wasDisconnected = !player.connected;
    const prevConnectedCount = this.getConnectedPlayers().length;
    player.connected = true;

    const reclaimedCreator = this.reclaimHostIfEligible(player.id);

    // If everyone had disconnected mid-game and someone rejoins, revive turn loop cleanly
    if (
      prevConnectedCount === 0 &&
      this.room.phase === 'playing' &&
      this.room.drawDeck.length > 0 &&
      this.room.turnState !== 'waiting_roll'
    ) {
      this.room.pendingAlarmAction = 'select_next_roller';
      await this.ctx.storage.setAlarm(Date.now() + 1000);
    }

    this.saveRoom();
    if (wasDisconnected) {
      this.broadcastRoomState({
        type: 'toast',
        level: 'info',
        message: reclaimedCreator
          ? `👑 ${player.name} (เจ้าของห้อง) กลับเข้าห้องมาแล้ว!`
          : `🔄 ${player.name} กลับเข้าห้องมาแล้ว!`,
      });
    }
    return { code: this.room.code, playerId, room: this.serializeRoom(playerId) };
  }

  async fetch(request) {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }
    const url = new URL(request.url);
    const playerId = url.searchParams.get('playerId');
    if (!this.room || !playerId || !this.room.players[playerId]) {
      return new Response('Room or player not found', { status: 404 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ playerId });

    this.room.players[playerId].connected = true;
    const reclaimedCreator = this.reclaimHostIfEligible(playerId);
    this.saveRoom();

    server.send(JSON.stringify({ type: 'room_state', room: this.serializeRoom(playerId) }));
    this.broadcastRoomState(
      reclaimedCreator
        ? {
            type: 'toast',
            level: 'info',
            message: `👑 ${this.room.players[playerId].name} (เจ้าของห้อง) กลับเข้าห้องมาแล้ว!`,
          }
        : null
    );
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (!this.room) return;
    const attachment = ws.deserializeAttachment() || {};
    const playerId = attachment.playerId;
    const player = this.room.players[playerId];
    if (!player) return;

    this.checkHostGraceTimeout();

    let msg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
    } catch {
      return;
    }

    try {
      switch (msg.type) {
        case 'update_board':
          this.handleUpdateBoard(player, msg);
          break;
        case 'update_settings':
          await this.handleUpdateSettings(player, msg.settings || {});
          break;
        case 'start_game':
          await this.handleStartGame(player);
          break;
        case 'roll_item':
          await this.handleRollItem(player, Boolean(msg.hostOverride));
          break;
        case 'update_marks':
          this.handleUpdateMarks(player, msg.markedIndices);
          break;
        case 'player_chat':
          this.handlePlayerChat(player, msg.text);
          break;
        case 'tease_board':
          this.handleTeaseBoard(player, msg.markedIndices);
          break;
        case 'claim_bingo':
          await this.handleClaimBingo(ws, player, msg.markedIndices);
          break;
        case 'new_round':
          await this.handleNewRound(player);
          break;
        case 'leave_room':
          await this.handleDisconnect(playerId, true);
          ws.close(1000, 'Left room');
          break;
        default:
          break;
      }
    } catch (err) {
      ws.send(JSON.stringify({ type: 'error', message: err.message || 'เกิดข้อผิดพลาด' }));
    }
  }

  async webSocketClose(ws) {
    const attachment = ws.deserializeAttachment() || {};
    if (attachment.playerId) await this.handleDisconnect(attachment.playerId, false);
  }

  async webSocketError(ws) {
    const attachment = ws.deserializeAttachment() || {};
    if (attachment.playerId) await this.handleDisconnect(attachment.playerId, false);
  }

  async alarm() {
    if (!this.room) return;
    const action = this.room.pendingAlarmAction;
    this.room.pendingAlarmAction = null;

    if (action === 'transfer_host_grace') {
      this.checkHostGraceTimeout();
      return;
    }

    this.checkHostGraceTimeout();
    if (this.room.phase !== 'playing') return;

    if (action === 'select_next_roller') {
      await this.startTurnSelection();
    } else if (action === 'finish_roulette') {
      await this.finishTurnSelection();
    } else if (action === 'complete_roll') {
      const byName = this.room.pendingRollByName || 'ระบบ';
      this.room.pendingRollByName = null;
      await this.executeDraw(byName);
    } else if (action === 'auto_roll_timeout') {
      if (this.room.turnState === 'waiting_roll') {
        const roller = this.room.players[this.room.currentRollerId];
        await this.beginRollAnimation(`${roller?.name || 'ระบบ'} (สุ่มอัตโนมัติ)`);
      }
    }
  }

  getConnectedPlayers() {
    return Object.values(this.room.players).filter((p) => p.connected);
  }

  getPoolMap() {
    return new Map(this.room.pool.map((item) => [item.id, item]));
  }

  validateBoard(board) {
    if (!Array.isArray(board) || board.length !== 25) {
      return { ok: false, error: 'กระดานต้องมีครบ 25 ช่อง' };
    }
    const poolMap = this.getPoolMap();
    const seen = new Set();
    const requiredUnique = this.room.settings.freeCenter ? 24 : 25;

    for (let i = 0; i < 25; i++) {
      const cell = board[i];
      if (this.room.settings.freeCenter && i === 12) {
        if (cell !== 'FREE') return { ok: false, error: 'ช่องตรงกลางต้องเป็น FREE' };
        continue;
      }
      if (!cell || cell === 'FREE') {
        return { ok: false, error: `กรุณาเลือกคำ/ตัวเลขให้ครบทุกช่อง (ขาดช่องที่ ${i + 1})` };
      }
      if (!poolMap.has(cell)) {
        return { ok: false, error: 'พบตัวเลขหรือคำศัพท์ที่ไม่ได้อยู่ในชุด 75 ตัวของรอบนี้' };
      }
      if (seen.has(cell)) {
        return { ok: false, error: 'พบตัวเลขหรือคำศัพท์ซ้ำกันในกระดาน! ห้ามใส่ซ้ำกัน' };
      }
      seen.add(cell);
    }
    if (seen.size !== requiredUnique) {
      return { ok: false, error: `ต้องมีตัวเลข/คำศัพท์ไม่ซ้ำกันครบ ${requiredUnique} ช่อง` };
    }
    return { ok: true };
  }

  handleUpdateBoard(player, { board, ready }) {
    if (this.room.phase !== 'setup') throw new Error('ไม่สามารถแก้กระดานระหว่างเล่นเกมได้');
    const poolMap = this.getPoolMap();

    if (Array.isArray(board) && board.length === 25) {
      const seen = new Set();
      player.board = board.map((cell, idx) => {
        if (this.room.settings.freeCenter && idx === 12) return 'FREE';
        if (!cell || cell === 'FREE' || !poolMap.has(cell) || seen.has(cell)) return null;
        seen.add(cell);
        return cell;
      });
    }

    if (ready === true) {
      const check = this.validateBoard(player.board);
      if (!check.ok) {
        player.ready = false;
        throw new Error(check.error);
      }
      player.ready = true;
    } else if (ready === false) {
      player.ready = false;
    }

    this.saveRoom();
    this.broadcastRoomState();
  }

  async handleUpdateSettings(player, newSettings) {
    if (this.room.hostId !== player.id) {
      throw new Error('เฉพาะหัวหน้าห้องเท่านั้นที่เปลี่ยนตั้งค่าห้องได้');
    }
    if (this.room.phase !== 'setup') {
      throw new Error('เปลี่ยนโหมด/ตั้งค่าได้เฉพาะช่วงเตรียมพร้อมก่อนเริ่มเกม');
    }

    const prevMode = this.room.settings.mode;
    const prevFree = this.room.settings.freeCenter;
    const prevRulesSig = JSON.stringify({
      extraPatterns: this.room.settings.extraPatterns || [],
      customPatterns: this.room.settings.customPatterns || [],
      freeCenter: prevFree,
    });
    const merged = sanitizeSettings({ ...this.room.settings, ...newSettings });
    const nextRulesSig = JSON.stringify({
      extraPatterns: merged.extraPatterns,
      customPatterns: merged.customPatterns,
      freeCenter: merged.freeCenter,
    });
    const rulesChanged = prevRulesSig !== nextRulesSig;

    let resetBoards = false;
    if (merged.mode !== prevMode || merged.customSheetId !== this.room.settings.customSheetId) {
      this.room.pool = await this.buildPool(merged.mode, merged.customSheetId);
      resetBoards = true;
      for (const p of Object.values(this.room.players)) {
        p.board = createEmptyBoard(merged.freeCenter);
        p.markedIndices = merged.freeCenter ? [12] : [];
        p.ready = false;
      }
    } else if (merged.freeCenter !== prevFree) {
      resetBoards = true;
      for (const p of Object.values(this.room.players)) {
        p.board[12] = merged.freeCenter ? 'FREE' : null;
        p.markedIndices = merged.freeCenter ? [12] : [];
        p.ready = false;
      }
    }

    this.room.settings = merged;
    this.saveRoom();

    this.broadcastRoomState({
      type: 'settings_updated',
      resetBoards,
      rulesChanged,
      message: rulesChanged
        ? '⭐ หัวหน้าห้องอัปเดตกติกาการบิงโกใหม่แล้ว!'
        : '⚙️ หัวหน้าห้องอัปเดตโหมด/ตั้งค่าห้องแล้ว!',
    });
  }

  async handleStartGame(player) {
    if (this.room.hostId !== player.id) throw new Error('เฉพาะหัวหน้าห้องเท่านั้นที่กดเริ่มเกมได้');
    if (this.room.phase !== 'setup') throw new Error('เกมกำลังดำเนินอยู่แล้ว');

    const connected = this.getConnectedPlayers();
    if (connected.length === 0) throw new Error('ไม่มีผู้เล่นในห้อง');

    const autoFilledNames = [];
    for (const p of connected) {
      if (!this.validateBoard(p.board).ok) {
        p.board = generateAutoBoard(this.room.pool, this.room.settings.freeCenter, p.board);
        autoFilledNames.push(p.name);
      }
      p.ready = true;
      p.markedIndices = this.room.settings.freeCenter ? [12] : [];
    }

    this.room.phase = 'playing';
    this.room.drawDeck = shuffle(this.room.pool);
    this.room.drawnIds = [];
    this.room.history = [];
    this.room.lastMathOp = null;
    this.room.turnBag = [];
    this.room.winner = null;
    this.room.revealEndsAt = null;
    this.room.pendingRollByName = null;
    this.room.pendingAlarmAction = 'select_next_roller';
    this.saveRoom();

    this.broadcastRoomState({ type: 'game_started', autoFilledNames });
    await this.ctx.storage.setAlarm(Date.now() + 800);
  }

  pickNextRoller() {
    const connected = this.getConnectedPlayers();
    if (connected.length === 0) return null;

    if (this.room.settings.turnMode === 'random') {
      return connected[Math.floor(Math.random() * connected.length)];
    }

    const connectedIds = new Set(connected.map((p) => p.id));
    this.room.turnBag = (this.room.turnBag || []).filter((id) => connectedIds.has(id));
    if (this.room.turnBag.length === 0) {
      this.room.turnBag = shuffle(connected.map((p) => p.id));
    }
    const nextId = this.room.turnBag.shift();
    return this.room.players[nextId] || connected[0];
  }

  async startTurnSelection() {
    if (this.room.phase !== 'playing') return;
    if (this.room.drawDeck.length === 0) {
      this.room.turnState = 'idle';
      this.room.currentRollerId = null;
      this.room.turnDeadlineAt = null;
      this.room.revealEndsAt = null;
      this.saveRoom();
      this.broadcastRoomState({
        type: 'toast',
        level: 'warning',
        message: 'สุ่มครบทั้ง 75 ตัวแล้ว! ตรวจกระดานและกด BINGO ได้เลย',
      });
      return;
    }

    const chosen = this.pickNextRoller();
    if (!chosen) return;

    this.room.turnState = 'selecting';
    this.room.currentRollerId = chosen.id;
    this.room.turnDeadlineAt = null;
    this.room.revealEndsAt = null;
    this.room.pendingAlarmAction = 'finish_roulette';
    this.saveRoom();

    const connected = this.getConnectedPlayers();
    this.broadcastRaw({
      type: 'turn_selecting',
      chosenPlayerId: chosen.id,
      chosenPlayerName: chosen.name,
      chosenPlayerAvatar: chosen.avatar,
      chosenPlayerAvatarImage: chosen.avatarImage || null,
      candidates: connected.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        avatarImage: p.avatarImage || null,
      })),
    });

    const delayMs = connected.length > 1 ? ROULETTE_MS_MULTI : ROULETTE_MS_SOLO;
    await this.ctx.storage.setAlarm(Date.now() + delayMs);
  }

  async finishTurnSelection() {
    if (this.room.phase !== 'playing') return;
    const roller = this.room.players[this.room.currentRollerId];
    if (!roller || !roller.connected) {
      await this.startTurnSelection();
      return;
    }

    const now = Date.now();
    const seconds = this.room.settings.turnSeconds;
    this.room.turnState = 'waiting_roll';
    this.room.turnReadyAt = now;
    this.room.turnDeadlineAt = seconds > 0 ? now + seconds * 1000 : null;
    this.room.pendingAlarmAction = seconds > 0 ? 'auto_roll_timeout' : null;
    this.saveRoom();

    this.broadcastRoomState({
      type: 'turn_ready',
      currentRollerId: roller.id,
      currentRollerName: roller.name,
      turnReadyAt: this.room.turnReadyAt,
      turnDeadlineAt: this.room.turnDeadlineAt,
    });

    if (seconds > 0) {
      await this.ctx.storage.setAlarm(now + seconds * 1000 + 300);
    }
  }

  async handleRollItem(player, hostOverride) {
    if (this.room.phase !== 'playing') throw new Error('เกมยังไม่ได้เริ่มหรือจบไปแล้ว');
    if (this.room.turnState !== 'waiting_roll') {
      throw new Error('รอสักครู่ ให้เพื่อนๆ เช็กกระดานให้เสร็จก่อนนะ');
    }

    const isRoller = this.room.currentRollerId === player.id;
    const isHostSkip = hostOverride && this.room.hostId === player.id;
    const isUnlimitedAssist = hostOverride && this.room.settings.turnSeconds === 0;
    if (!isRoller && !isHostSkip && !isUnlimitedAssist) {
      throw new Error('ตานี้ยังไม่ถึงคิวคุณกดสุ่มนะ');
    }

    if (!isRoller && !isHostSkip && isUnlimitedAssist) {
      const elapsed = Date.now() - (this.room.turnReadyAt || 0);
      if (elapsed < ASSIST_WAIT_MS - 500) {
        const remainSec = Math.ceil((ASSIST_WAIT_MS - elapsed) / 1000);
        throw new Error(`รอให้เพื่อนกดเองก่อนนะ (อีก ${remainSec} วิถึงกดสุ่มแทนได้)`);
      }
    }

    const rollerLabel = isRoller
      ? player.name
      : isHostSkip
        ? `${player.name} (หัวหน้าห้องสุ่มแทน)`
        : `${player.name} (กดสุ่มแทนหลังครบ 30 วิ)`;
    await this.beginRollAnimation(rollerLabel);
  }

  async beginRollAnimation(drawnByName) {
    if (this.room.phase !== 'playing' || this.room.drawDeck.length === 0) return;
    this.room.turnState = 'rolling';
    this.room.turnReadyAt = null;
    this.room.turnDeadlineAt = null;
    this.room.pendingRollByName = drawnByName;
    this.room.pendingAlarmAction = 'complete_roll';
    this.saveRoom();

    this.broadcastRoomState({
      type: 'item_rolling',
      drawnByName,
    });

    await this.ctx.storage.setAlarm(Date.now() + ROLL_SPIN_MS);
  }

  async executeDraw(drawnByName) {
    if (this.room.phase !== 'playing' || this.room.drawDeck.length === 0) return;

    const item = this.room.drawDeck.shift();
    this.room.drawnIds.push(item.id);
    const turn = this.room.history.length + 1;

    let display = item.label;
    let answer = item.label;
    let op = null;

    if (this.room.settings.mode === 'math') {
      const problem = generateMathProblem(
        item.value,
        this.room.settings.mathDifficulty,
        this.room.lastMathOp,
        turn - 1
      );
      display = problem.expression;
      answer = String(problem.answer);
      op = problem.op;
      this.room.lastMathOp = problem.op;
    }

    const entry = {
      turn,
      id: item.id,
      display,
      answer,
      hint: item.hint || '',
      op,
      drawnByName,
      drawnAt: Date.now(),
    };

    this.room.history.push(entry);
    this.room.turnState = 'revealing';
    this.room.turnDeadlineAt = null;
    this.room.revealEndsAt = Date.now() + REVEAL_PAUSE_MS;
    this.room.pendingAlarmAction = 'select_next_roller';
    this.saveRoom();

    this.broadcastRoomState({
      type: 'item_drawn',
      entry: this.serializeHistoryEntry(entry),
      revealEndsAt: this.room.revealEndsAt,
    });

    await this.ctx.storage.setAlarm(this.room.revealEndsAt);
  }

  handleUpdateMarks(player, markedIndices) {
    if (this.room.phase !== 'playing' || !Array.isArray(markedIndices)) return;
    const drawnSet = new Set(this.room.drawnIds);
    const clean = [
      ...new Set(
        markedIndices.filter((i) => {
          if (!Number.isInteger(i) || i < 0 || i >= 25) return false;
          if (this.room.settings.freeCenter && i === 12) return true;
          const cellId = player.board[i];
          return Boolean(cellId && drawnSet.has(cellId));
        })
      ),
    ];
    if (this.room.settings.freeCenter && !clean.includes(12)) clean.push(12);
    player.markedIndices = clean;
    this.saveRoom();
  }

  handlePlayerChat(player, rawText) {
    const text = String(rawText || '').replace(/\s+/g, ' ').trim().slice(0, 50);
    if (!text) return;
    const now = Date.now();
    if (player.lastChatAt && now - player.lastChatAt < 1800) {
      throw new Error('พิมพ์เร็วไปนิด รอสักครู่นะ');
    }
    player.lastChatAt = now;
    this.saveRoom();

    this.broadcastRaw({
      type: 'chat_bubble',
      chat: {
        playerId: player.id,
        name: player.name,
        avatar: player.avatar,
        avatarImage: player.avatarImage || null,
        text,
        sentAt: now,
        expiresAt: now + 6500,
      },
    });
  }

  handleTeaseBoard(player, markedIndices) {
    if (this.room.phase !== 'playing') {
      throw new Error('โชว์แผงยั่วเพื่อนได้เฉพาะตอนกำลังเล่นเกมนะ');
    }
    const now = Date.now();
    if (player.lastTeaseAt && now - player.lastTeaseAt < 5000) {
      throw new Error('เพิ่งโชว์แผงไป รอสัก 5 วินาทีค่อยยั่วเพื่อนใหม่นะ');
    }
    if (Array.isArray(markedIndices)) {
      this.handleUpdateMarks(player, markedIndices);
    }

    const markedSet = new Set(player.markedIndices);
    if (this.room.settings.freeCenter) markedSet.add(12);

    const activePatterns = getActiveWinPatterns(this.room.settings);
    const patternInfos = activePatterns.map((pat) => {
      const missing = pat.cells.filter((idx) => !markedSet.has(idx));
      return { ...pat, missing };
    });
    const minRemaining = Math.min(...patternInfos.map((l) => l.missing.length));
    const oneAwayCount = patternInfos.filter((l) => l.missing.length === 1).length;
    const zeroAwayCount = patternInfos.filter((l) => l.missing.length === 0).length;
    const hotInfos =
      minRemaining <= 2 ? patternInfos.filter((l) => l.missing.length === minRemaining) : [];
    // Only draw straight SVG lines for 5-cell standard lines; custom/extra patterns highlight via cells!
    const hotLines = hotInfos.filter((l) => l.isStandard).map((l) => l.cells);
    const hotLineCells = [...new Set(hotInfos.flatMap((l) => l.cells))];
    const waitingCells = [...new Set(hotInfos.flatMap((l) => l.missing))];

    player.lastTeaseAt = now;
    this.saveRoom();

    // Intentionally omits all numbers/words — only shares marked positions & hot patterns
    this.broadcastRaw({
      type: 'board_teased',
      tease: {
        playerId: player.id,
        name: player.name,
        avatar: player.avatar,
        avatarImage: player.avatarImage || null,
        freeCenter: Boolean(this.room.settings.freeCenter),
        markedIndices: [...markedSet],
        markedCount: markedSet.size,
        minRemaining,
        oneAwayCount,
        zeroAwayCount,
        hotLines,
        hotLineCells,
        waitingCells,
        sentAt: now,
        expiresAt: now + 7500,
      },
    });
  }

  async handleClaimBingo(ws, player, markedIndices) {
    if (this.room.phase !== 'playing') throw new Error('เกมยังไม่ได้เริ่มหรือมีผู้ชนะแล้ว');
    if (Array.isArray(markedIndices)) this.handleUpdateMarks(player, markedIndices);

    const markedSet = new Set(player.markedIndices);
    if (this.room.settings.freeCenter) markedSet.add(12);
    const drawnSet = new Set(this.room.drawnIds);

    let winningPattern = null;
    let hasMarkedUnverifiedLine = false;
    const activePatterns = getActiveWinPatterns(this.room.settings);

    for (const pat of activePatterns) {
      if (!pat.cells.every((idx) => markedSet.has(idx))) continue;
      const allVerified = pat.cells.every((idx) => {
        if (this.room.settings.freeCenter && idx === 12) return true;
        return drawnSet.has(player.board[idx]);
      });
      if (allVerified) {
        winningPattern = pat;
        break;
      }
      hasMarkedUnverifiedLine = true;
    }

    const poolMap = this.getPoolMap();
    const boardLabels = player.board.map((id) =>
      id === 'FREE' ? 'FREE' : (poolMap.get(id)?.label ?? id)
    );

    if (!winningPattern) {
      const hasExtra =
        (this.room.settings.extraPatterns?.length || 0) +
          (this.room.settings.customPatterns?.length || 0) >
        0;
      const reason = hasMarkedUnverifiedLine
        ? this.room.settings.mode === 'math'
          ? 'ยังไม่บิงโก! มีบางช่องที่ตัวเลขยังไม่ออกหรือคิดเลขคลาดเคลื่อน'
          : 'ยังไม่บิงโก! มีบางช่องที่คำ/ตัวเลขยังไม่ถูกสุ่มออก'
        : hasExtra
          ? 'ยังไม่ครบตามกติกาห้องนี้ (กดดูรูปแนวชนะได้ที่ปุ่ม 📜 กติกาห้อง)'
          : 'ยังไม่ครบ 1 แถว (ต้องเรียงครบ 5 ช่อง แนวนอน แนวตั้ง หรือแนวทแยง)';

      ws.send(
        JSON.stringify({
          type: 'bingo_check_failed',
          attempt: {
            playerId: player.id,
            name: player.name,
            avatar: player.avatar,
            avatarImage: player.avatarImage || null,
            message: reason,
            board: boardLabels,
            markedIndices: [...markedSet],
            turnsPlayed: this.room.history.length,
          },
        })
      );
      return;
    }

    await this.ctx.storage.deleteAlarm();
    this.room.phase = 'finished';
    this.room.turnState = 'idle';
    this.room.turnReadyAt = null;
    this.room.turnDeadlineAt = null;
    this.room.revealEndsAt = null;
    this.room.pendingAlarmAction = null;
    this.room.winner = {
      playerId: player.id,
      name: player.name,
      avatar: player.avatar,
      avatarImage: player.avatarImage || null,
      winningLine: winningPattern.cells,
      winningPatternName: winningPattern.name,
      winningLabels: winningPattern.cells.map((idx) => boardLabels[idx]),
      board: boardLabels,
      markedIndices: [...markedSet],
      turnsPlayed: this.room.history.length,
    };
    this.saveRoom();

    this.broadcastRoomState({ type: 'bingo_won', winner: this.room.winner });
  }

  async handleNewRound(player) {
    if (this.room.hostId !== player.id) throw new Error('เฉพาะหัวหน้าห้องเท่านั้นที่เริ่มรอบใหม่ได้');

    await this.ctx.storage.deleteAlarm();
    // Preserve current 75-item pool so players' existing boards remain 100% valid across rounds
    if (!Array.isArray(this.room.pool) || this.room.pool.length < 25) {
      this.room.pool = await this.buildPool(this.room.settings.mode, this.room.settings.customSheetId);
    }
    const poolMap = this.getPoolMap();

    this.room.phase = 'setup';
    this.room.drawDeck = [];
    this.room.drawnIds = [];
    this.room.history = [];
    this.room.lastMathOp = null;
    this.room.turnBag = [];
    this.room.turnState = 'idle';
    this.room.currentRollerId = null;
    this.room.turnReadyAt = null;
    this.room.turnDeadlineAt = null;
    this.room.revealEndsAt = null;
    this.room.pendingRollByName = null;
    this.room.pendingAlarmAction = null;
    this.room.winner = null;
    this.room.roundNumber += 1;

    for (const p of Object.values(this.room.players)) {
      if (Array.isArray(p.board) && p.board.length === 25) {
        const seen = new Set();
        p.board = p.board.map((cell, idx) => {
          if (this.room.settings.freeCenter && idx === 12) return 'FREE';
          if (!cell || cell === 'FREE' || !poolMap.has(cell) || seen.has(cell)) return null;
          seen.add(cell);
          return cell;
        });
      } else {
        p.board = createEmptyBoard(this.room.settings.freeCenter);
      }
      p.markedIndices = this.room.settings.freeCenter ? [12] : [];
      p.ready = false;
    }
    this.saveRoom();

    this.broadcastRoomState({
      type: 'toast',
      level: 'success',
      message: `เริ่มรอบที่ ${this.room.roundNumber} แล้ว! คงแผงเดิมไว้ให้ทุกคน กด "พร้อมแล้ว!" เล่นต่อ หรือกดสุ่ม/แก้แผงใหม่ได้เลย`,
    });
  }

  async handleDisconnect(playerId, isIntentionalLeave = false) {
    if (!this.room || !this.room.players[playerId]) return;
    if (!isIntentionalLeave) {
      const otherSockets = this.ctx.getWebSockets().filter((s) => {
        const att = s.deserializeAttachment() || {};
        return att.playerId === playerId && s.readyState === 1;
      });
      if (otherSockets.length > 0) return;
    }

    const player = this.room.players[playerId];
    const wasConnected = player.connected;
    player.connected = false;
    if (isIntentionalLeave && this.room.creatorId === playerId) {
      this.room.creatorId = null;
    }

    const connected = this.getConnectedPlayers();
    if (connected.length === 0) {
      if (this.room.hostId === playerId && !isIntentionalLeave) {
        this.room.hostDisconnectedAt = Date.now();
      }
      await this.ctx.storage.deleteAlarm();
      this.saveRoom();
      return;
    }

    if (this.room.hostId === playerId) {
      if (isIntentionalLeave) {
        this.room.hostId = connected[0].id;
        this.room.hostDisconnectedAt = null;
      } else {
        // Keep host crown during 30s grace window (e.g. switching to LINE to share invite link!)
        if (!this.room.hostDisconnectedAt) {
          this.room.hostDisconnectedAt = Date.now();
        }
        const hasActiveGameAlarm =
          this.room.phase === 'playing' &&
          this.room.pendingAlarmAction &&
          this.room.pendingAlarmAction !== 'transfer_host_grace';
        if (!hasActiveGameAlarm) {
          this.room.pendingAlarmAction = 'transfer_host_grace';
          await this.ctx.storage.setAlarm(Date.now() + HOST_GRACE_MS);
        }
      }
    }

    if (
      this.room.phase === 'playing' &&
      this.room.currentRollerId === playerId &&
      this.room.turnState === 'waiting_roll'
    ) {
      this.room.pendingAlarmAction = 'select_next_roller';
      await this.ctx.storage.setAlarm(Date.now() + 900);
    }

    this.saveRoom();
    if (wasConnected || isIntentionalLeave) {
      this.broadcastRoomState(
        isIntentionalLeave
          ? {
              type: 'toast',
              level: 'info',
              message: `${player.name} ออกจากห้องแล้ว`,
            }
          : null
      );
    }
  }

  serializeHistoryEntry(entry) {
    const exposeAnswer =
      this.room.settings.mode !== 'math' ||
      this.room.settings.mathShowAnswerInHistory ||
      this.room.phase === 'finished';

    return {
      turn: entry.turn,
      display: entry.display,
      answer: exposeAnswer ? entry.answer : null,
      hint: this.room.settings.showEnglishHints ? entry.hint : '',
      op: entry.op,
      drawnByName: entry.drawnByName,
      drawnAt: entry.drawnAt,
    };
  }

  serializeRoom(forPlayerId) {
    const me = this.room.players[forPlayerId];
    return {
      code: this.room.code,
      hostId: this.room.hostId,
      phase: this.room.phase,
      roundNumber: this.room.roundNumber,
      settings: this.room.settings,
      pool: this.room.pool,
      remainingCount: this.room.drawDeck.length,
      drawnCount: this.room.history.length,
      drawnIds: [...this.room.drawnIds],
      history: this.room.history.map((e) => this.serializeHistoryEntry(e)),
      turnState: this.room.turnState,
      currentRollerId: this.room.currentRollerId,
      turnReadyAt: this.room.turnReadyAt || null,
      turnDeadlineAt: this.room.turnDeadlineAt,
      revealEndsAt: this.room.revealEndsAt,
      serverNow: Date.now(),
      winner: this.room.winner,
      players: this.getConnectedPlayers().map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        avatarImage: p.avatarImage || null,
        ready: p.ready,
        isHost: p.id === this.room.hostId,
        filledCount: p.board.filter((c) => c && c !== 'FREE').length,
      })),
      me: me
        ? {
            id: me.id,
            name: me.name,
            avatar: me.avatar,
            avatarImage: me.avatarImage || null,
            ready: me.ready,
            board: me.board,
            markedIndices: me.markedIndices,
          }
        : null,
    };
  }

  broadcastRaw(payload) {
    const raw = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(raw);
      } catch {
        // Ignore closed socket
      }
    }
  }

  broadcastRoomState(extraEvent = null) {
    const extraRaw = extraEvent ? JSON.stringify(extraEvent) : null;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() || {};
      if (!att.playerId) continue;
      try {
        ws.send(JSON.stringify({ type: 'room_state', room: this.serializeRoom(att.playerId) }));
        if (extraRaw) ws.send(extraRaw);
      } catch {
        // Ignore closed socket
      }
    }
  }
}
