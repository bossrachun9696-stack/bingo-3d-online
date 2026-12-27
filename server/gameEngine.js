/**
 * Real-time multiplayer BINGO 3D game engine.
 * Manages rooms, 75-item pools, strict no-duplicate 5x5 board validation,
 * fair/random turn caller selection, countdown timers, and 1-line Bingo verification.
 */

const crypto = require('crypto');
const { generateMathProblem } = require('./mathGen');
const { sample75WordsFromTab } = require('./sheets');

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AVATARS = ['👦', '👧', '🦊', '🐱', '🐶', '🐼', '🐰', '🦁', '🐸', '🤖', '🦄', '🐨'];

const WIN_LINES = [
  // 5 horizontal rows
  [0, 1, 2, 3, 4],
  [5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14],
  [15, 16, 17, 18, 19],
  [20, 21, 22, 23, 24],
  // 5 vertical columns
  [0, 5, 10, 15, 20],
  [1, 6, 11, 16, 21],
  [2, 7, 12, 17, 22],
  [3, 8, 13, 18, 23],
  [4, 9, 14, 19, 24],
  // 2 diagonals
  [0, 6, 12, 18, 24],
  [4, 8, 12, 16, 20],
];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function generateId() {
  return crypto.randomBytes(6).toString('hex');
}

function createNumberPool() {
  const pool = [];
  for (let n = 1; n <= 75; n++) {
    pool.push({
      id: String(n),
      label: String(n),
      hint: '',
      value: n,
    });
  }
  return pool;
}

class BingoGameManager {
  constructor() {
    this.rooms = new Map();
    // Periodically clean up empty rooms older than 1 hour
    setInterval(() => this.cleanupOldRooms(), 10 * 60 * 1000).unref();
  }

  generateRoomCode() {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) {
        code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return crypto.randomBytes(3).toString('hex').toUpperCase();
  }

  async buildPoolForMode(mode, customSheetId = null) {
    if (mode === 'numbers' || mode === 'math') {
      return createNumberPool();
    }
    if (mode.startsWith('sheet:')) {
      const tabName = mode.slice('sheet:'.length);
      return await sample75WordsFromTab(tabName, customSheetId);
    }
    throw new Error('โหมดการเล่นไม่ถูกต้อง');
  }

  sanitizeAvatarImage(img) {
    if (typeof img !== 'string') return null;
    const trimmed = img.trim();
    if (!trimmed || trimmed.length > 48000) return null;
    if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return null;
    return trimmed;
  }

  sanitizeSettings(raw = {}) {
    const mode = typeof raw.mode === 'string' && raw.mode.trim() ? raw.mode.trim() : 'numbers';
    const mathDifficulty = raw.mathDifficulty === 'easy' ? 'easy' : 'all';
    const mathShowAnswerInHistory = Boolean(raw.mathShowAnswerInHistory);
    const freeCenter = raw.freeCenter !== undefined ? Boolean(raw.freeCenter) : true;
    const turnMode = raw.turnMode === 'random' ? 'random' : 'fair';
    const allowedTimers = [0, 30, 45, 60];
    const parsedTimer = raw.turnSeconds === undefined ? 0 : Number(raw.turnSeconds);
    const turnSeconds = allowedTimers.includes(parsedTimer) ? parsedTimer : 0;
    const showEnglishHints = Boolean(raw.showEnglishHints);
    const customSheetId = typeof raw.customSheetId === 'string' && raw.customSheetId.trim()
      ? raw.customSheetId.trim()
      : null;

    return {
      mode,
      mathDifficulty,
      mathShowAnswerInHistory,
      freeCenter,
      turnMode,
      turnSeconds,
      showEnglishHints,
      customSheetId,
    };
  }

  async createRoom(ws, { name, avatar, avatarImage, settings }) {
    const cleanName = this.cleanNickname(name);
    const cleanSettings = this.sanitizeSettings(settings);
    const pool = await this.buildPoolForMode(cleanSettings.mode, cleanSettings.customSheetId);
    const code = this.generateRoomCode();
    const playerId = generateId();

    const player = {
      id: playerId,
      name: cleanName,
      avatar: avatar || AVATARS[0],
      avatarImage: this.sanitizeAvatarImage(avatarImage),
      ws,
      connected: true,
      ready: false,
      board: this.createEmptyBoard(cleanSettings.freeCenter),
      markedIndices: cleanSettings.freeCenter ? [12] : [],
      joinedAt: Date.now(),
    };

    const room = {
      code,
      hostId: playerId,
      phase: 'setup', // 'setup' | 'playing' | 'finished'
      settings: cleanSettings,
      pool,
      poolMap: new Map(pool.map((item) => [item.id, item])),
      drawDeck: [],
      drawnIds: new Set(),
      history: [],
      lastMathOp: null,
      players: new Map([[playerId, player]]),
      turnBag: [],
      turnState: 'idle', // 'idle' | 'selecting' | 'waiting_roll' | 'rolling' | 'revealing'
      currentRollerId: null,
      turnDeadlineAt: null,
      revealEndsAt: null,
      turnTimer: null,
      nextTurnTimer: null,
      winner: null,
      roundNumber: 1,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    this.rooms.set(code, room);
    ws._roomCode = code;
    ws._playerId = playerId;

    this.sendToPlayer(player, {
      type: 'joined_room',
      playerId,
      room: this.serializeRoom(room, playerId),
    });
    return room;
  }

  joinRoom(ws, { code, name, avatar, avatarImage }) {
    const normalizedCode = String(code || '').trim().toUpperCase();
    const room = this.rooms.get(normalizedCode);
    if (!room) {
      throw new Error(`ไม่พบห้องรหัส "${normalizedCode}" กรุณาตรวจสอบรหัสอีกครั้ง`);
    }

    const cleanName = this.cleanNickname(name);
    const playerId = generateId();
    const usedAvatars = new Set([...room.players.values()].map((p) => p.avatar));
    const pickedAvatar =
      avatar || AVATARS.find((a) => !usedAvatars.has(a)) || AVATARS[room.players.size % AVATARS.length];

    const player = {
      id: playerId,
      name: cleanName,
      avatar: pickedAvatar,
      avatarImage: this.sanitizeAvatarImage(avatarImage),
      ws,
      connected: true,
      ready: false,
      board: this.createEmptyBoard(room.settings.freeCenter),
      markedIndices: room.settings.freeCenter ? [12] : [],
      joinedAt: Date.now(),
    };

    // If joining mid-game, auto-fill a valid unique board so they can play right away!
    if (room.phase === 'playing') {
      player.board = this.generateAutoBoard(room.pool, room.settings.freeCenter);
      player.ready = true;
    }

    room.players.set(playerId, player);
    room.updatedAt = Date.now();
    ws._roomCode = normalizedCode;
    ws._playerId = playerId;

    this.sendToPlayer(player, {
      type: 'joined_room',
      playerId,
      room: this.serializeRoom(room, playerId),
    });

    this.broadcastRoomState(room, {
      type: 'toast',
      level: 'info',
      message: `${player.name} เข้าห้องมาแล้ว!`,
    });
  }

  async createRoomHttp({ name, avatar, avatarImage, settings }) {
    const fakeWs = {};
    const room = await this.createRoom(fakeWs, { name, avatar, avatarImage, settings });
    const playerId = fakeWs._playerId;
    return { code: room.code, playerId, room: this.serializeRoom(room, playerId) };
  }

  joinRoomHttp(code, { name, avatar, avatarImage }) {
    const fakeWs = {};
    this.joinRoom(fakeWs, { code, name, avatar, avatarImage });
    const room = this.rooms.get(fakeWs._roomCode);
    const playerId = fakeWs._playerId;
    return { code: room.code, playerId, room: this.serializeRoom(room, playerId) };
  }

  resumeRoomHttp(code, playerId) {
    const room = this.rooms.get(code);
    if (!room) throw new Error('ไม่พบห้องเดิมแล้ว');
    const player = room.players.get(playerId);
    if (!player) throw new Error('ไม่พบข้อมูลผู้เล่นเดิมในห้อง');
    const wasDisconnected = !player.connected;
    player.connected = true;
    if (!room.players.get(room.hostId)?.connected) {
      room.hostId = player.id;
    }
    if (wasDisconnected) {
      this.broadcastRoomState(room, {
        type: 'toast',
        level: 'info',
        message: `🔄 ${player.name} กลับเข้าห้องมาแล้ว!`,
      });
    }
    return { code: room.code, playerId, room: this.serializeRoom(room, playerId) };
  }

  attachSocket(ws, code, playerId) {
    const room = this.rooms.get(code);
    if (!room) throw new Error(`ไม่พบห้องรหัส "${code}"`);
    const player = room.players.get(playerId);
    if (!player) throw new Error('ไม่พบข้อมูลผู้เล่นในห้อง');
    player.ws = ws;
    player.connected = true;
    ws._roomCode = code;
    ws._playerId = playerId;
    this.sendToPlayer(player, {
      type: 'room_state',
      room: this.serializeRoom(room, playerId),
    });
    this.broadcastRoomState(room);
  }

  cleanNickname(name) {
    const trimmed = String(name || '').trim().slice(0, 18);
    return trimmed || `ผู้เล่น ${Math.floor(10 + Math.random() * 89)}`;
  }

  createEmptyBoard(freeCenter) {
    const arr = new Array(25).fill(null);
    if (freeCenter) arr[12] = 'FREE';
    return arr;
  }

  generateAutoBoard(pool, freeCenter, existingBoard = null) {
    const board = existingBoard ? [...existingBoard] : this.createEmptyBoard(freeCenter);
    if (freeCenter) {
      board[12] = 'FREE';
    } else if (board[12] === 'FREE') {
      board[12] = null;
    }

    const used = new Set(board.filter((id) => id && id !== 'FREE'));
    const available = shuffle(pool.map((item) => item.id).filter((id) => !used.has(id)));
    let cursor = 0;

    for (let i = 0; i < 25; i++) {
      if (freeCenter && i === 12) continue;
      if (!board[i] || board[i] === 'FREE') {
        board[i] = available[cursor++];
      }
    }
    return board;
  }

  validateBoard(room, board) {
    if (!Array.isArray(board) || board.length !== 25) {
      return { ok: false, error: 'กระดานต้องมีครบ 25 ช่อง' };
    }
    const seen = new Set();
    const requiredUnique = room.settings.freeCenter ? 24 : 25;

    for (let i = 0; i < 25; i++) {
      const cell = board[i];
      if (room.settings.freeCenter && i === 12) {
        if (cell !== 'FREE') {
          return { ok: false, error: 'ช่องตรงกลางต้องเป็น FREE' };
        }
        continue;
      }
      if (!cell || cell === 'FREE') {
        return { ok: false, error: `กรุณาเลือกคำ/ตัวเลขให้ครบทุกช่อง (ขาดช่องที่ ${i + 1})` };
      }
      if (!room.poolMap.has(cell)) {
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

  updateBoard(ws, { board, ready }) {
    const { room, player } = this.requirePlayer(ws);
    if (room.phase !== 'setup') {
      throw new Error('ไม่สามารถแก้กระดานระหว่างเล่นเกมได้');
    }

    if (Array.isArray(board) && board.length === 25) {
      // Sanitize partial board and enforce no duplicates even while editing
      const seen = new Set();
      const sanitized = board.map((cell, idx) => {
        if (room.settings.freeCenter && idx === 12) return 'FREE';
        if (!cell || cell === 'FREE') return null;
        if (!room.poolMap.has(cell)) return null;
        if (seen.has(cell)) return null;
        seen.add(cell);
        return cell;
      });
      player.board = sanitized;
    }

    if (ready === true) {
      const check = this.validateBoard(room, player.board);
      if (!check.ok) {
        player.ready = false;
        throw new Error(check.error);
      }
      player.ready = true;
    } else if (ready === false) {
      player.ready = false;
    }

    room.updatedAt = Date.now();
    this.broadcastRoomState(room);
  }

  async updateRoomSettings(ws, newSettings) {
    const { room, player } = this.requirePlayer(ws);
    if (room.hostId !== player.id) {
      throw new Error('เฉพาะหัวหน้าห้องเท่านั้นที่เปลี่ยนตั้งค่าได้');
    }
    if (room.phase !== 'setup') {
      throw new Error('เปลี่ยนตั้งค่าได้เฉพาะช่วงจัดกระดานก่อนเริ่มเกม');
    }

    const prevMode = room.settings.mode;
    const prevFree = room.settings.freeCenter;
    const merged = this.sanitizeSettings({ ...room.settings, ...newSettings });

    if (merged.mode !== prevMode) {
      room.pool = await this.buildPoolForMode(merged.mode, merged.customSheetId);
      room.poolMap = new Map(room.pool.map((item) => [item.id, item]));
      for (const p of room.players.values()) {
        p.board = this.createEmptyBoard(merged.freeCenter);
        p.markedIndices = merged.freeCenter ? [12] : [];
        p.ready = false;
      }
    } else if (merged.freeCenter !== prevFree) {
      for (const p of room.players.values()) {
        p.board[12] = merged.freeCenter ? 'FREE' : null;
        p.markedIndices = merged.freeCenter ? [12] : [];
        p.ready = false;
      }
    }

    room.settings = merged;
    room.updatedAt = Date.now();
    this.broadcastRoomState(room, {
      type: 'toast',
      level: 'info',
      message: 'หัวหน้าห้องอัปเดตการตั้งค่าห้องแล้ว',
    });
  }

  startGame(ws) {
    const { room, player } = this.requirePlayer(ws);
    if (room.hostId !== player.id) {
      throw new Error('เฉพาะหัวหน้าห้องเท่านั้นที่กดเริ่มเกมได้');
    }
    if (room.phase !== 'setup') {
      throw new Error('เกมกำลังดำเนินอยู่แล้ว');
    }

    const connectedPlayers = this.getConnectedPlayers(room);
    if (connectedPlayers.length === 0) {
      throw new Error('ไม่มีผู้เล่นในห้อง');
    }

    // Validate ready boards; auto-fill anyone who hasn't finished yet so the room isn't blocked forever
    const unreadyNames = [];
    for (const p of connectedPlayers) {
      const check = this.validateBoard(room, p.board);
      if (!check.ok) {
        p.board = this.generateAutoBoard(room.pool, room.settings.freeCenter, p.board);
        unreadyNames.push(p.name);
      }
      p.ready = true;
      p.markedIndices = room.settings.freeCenter ? [12] : [];
    }

    room.phase = 'playing';
    room.drawDeck = shuffle(room.pool);
    room.drawnIds = new Set();
    room.history = [];
    room.lastMathOp = null;
    room.turnBag = [];
    room.winner = null;
    room.updatedAt = Date.now();

    this.broadcastRoomState(room, {
      type: 'game_started',
      autoFilledNames: unreadyNames,
    });

    // Kick off first random roller selection
    this.scheduleNextTurnSelection(room, 600);
  }

  clearRoomTimers(room) {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    if (room.nextTurnTimer) {
      clearTimeout(room.nextTurnTimer);
      room.nextTurnTimer = null;
    }
  }

  scheduleNextTurnSelection(room, delayMs = 2400) {
    this.clearRoomTimers(room);
    if (room.phase !== 'playing') return;
    if (room.drawDeck.length === 0) {
      room.turnState = 'idle';
      room.currentRollerId = null;
      room.turnDeadlineAt = null;
      this.broadcastRoomState(room, {
        type: 'toast',
        level: 'warning',
        message: 'สุ่มครบทั้ง 75 ตัวแล้ว! ตรวจกระดานและกด BINGO ได้เลย',
      });
      return;
    }

    room.nextTurnTimer = setTimeout(() => {
      this.startTurnSelection(room);
    }, delayMs);
  }

  pickNextRoller(room) {
    const connected = this.getConnectedPlayers(room);
    if (connected.length === 0) return null;

    if (room.settings.turnMode === 'random') {
      return connected[Math.floor(Math.random() * connected.length)];
    }

    // Fair cycle: every connected player rolls once before bag refills
    const connectedIds = new Set(connected.map((p) => p.id));
    room.turnBag = room.turnBag.filter((id) => connectedIds.has(id));
    if (room.turnBag.length === 0) {
      room.turnBag = shuffle(connected.map((p) => p.id));
    }
    const nextId = room.turnBag.shift();
    return room.players.get(nextId) || connected[0];
  }

  startTurnSelection(room) {
    if (room.phase !== 'playing' || room.drawDeck.length === 0) return;

    const chosen = this.pickNextRoller(room);
    if (!chosen) return;

    room.turnState = 'selecting';
    room.currentRollerId = chosen.id;
    room.turnDeadlineAt = null;

    // Broadcast roulette animation event so all devices see who gets picked!
    this.broadcastToRoom(room, {
      type: 'turn_selecting',
      chosenPlayerId: chosen.id,
      chosenPlayerName: chosen.name,
      chosenPlayerAvatar: chosen.avatar,
      candidates: this.getConnectedPlayers(room).map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
      })),
    });

    const rouletteDurationMs = this.getConnectedPlayers(room).length > 1 ? 1300 : 450;
    room.nextTurnTimer = setTimeout(() => {
      if (room.phase !== 'playing') return;
      room.turnState = 'waiting_roll';
      const seconds = room.settings.turnSeconds;
      room.turnDeadlineAt = seconds > 0 ? Date.now() + seconds * 1000 : null;

      this.broadcastRoomState(room, {
        type: 'turn_ready',
        currentRollerId: chosen.id,
        currentRollerName: chosen.name,
        turnDeadlineAt: room.turnDeadlineAt,
      });

      if (seconds > 0) {
        room.turnTimer = setTimeout(() => {
          if (room.phase === 'playing' && room.turnState === 'waiting_roll') {
            this.executeDraw(room, `${chosen.name} (สุ่มอัตโนมัติ)`);
          }
        }, seconds * 1000 + 300);
      }
    }, rouletteDurationMs);
  }

  rollNextItem(ws, { hostOverride = false } = {}) {
    const { room, player } = this.requirePlayer(ws);
    if (room.phase !== 'playing') {
      throw new Error('เกมยังไม่ได้เริ่มหรือจบไปแล้ว');
    }
    if (room.turnState !== 'waiting_roll') {
      throw new Error('กรุณารอสักครู่ กำลังสุ่มรอบถัดไป');
    }
    const isRoller = room.currentRollerId === player.id;
    const isHostSkip = hostOverride && room.hostId === player.id;
    const isUnlimitedAssist = hostOverride && room.settings.turnSeconds === 0;
    if (!isRoller && !isHostSkip && !isUnlimitedAssist) {
      throw new Error('ตานี้ยังไม่ถึงคิวคุณกดสุ่มนะ');
    }

    const rollerLabel = isRoller
      ? player.name
      : isHostSkip
        ? `${player.name} (หัวหน้าห้องสุ่มแทน)`
        : `${player.name} (กดสุ่มแทน)`;
    this.executeDraw(room, rollerLabel);
  }

  executeDraw(room, drawnByName) {
    this.clearRoomTimers(room);
    if (room.phase !== 'playing' || room.drawDeck.length === 0) return;

    const item = room.drawDeck.shift();
    room.drawnIds.add(item.id);
    const turn = room.history.length + 1;

    let display = item.label;
    let answer = item.label;
    let op = null;

    if (room.settings.mode === 'math') {
      const problem = generateMathProblem(
        item.value,
        room.settings.mathDifficulty,
        room.lastMathOp,
        turn - 1
      );
      display = problem.expression;
      answer = String(problem.answer);
      op = problem.op;
      room.lastMathOp = problem.op;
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

    room.history.push(entry);
    room.turnState = 'revealing';
    room.turnDeadlineAt = null;
    room.updatedAt = Date.now();

    this.broadcastRoomState(room, {
      type: 'item_drawn',
      entry: this.serializeHistoryEntry(room, entry),
    });

    // Pause briefly so everyone sees the draw & stamps their board, then pick next roller
    this.scheduleNextTurnSelection(room, 2500);
  }

  updateMarks(ws, { markedIndices }) {
    const { room, player } = this.requirePlayer(ws);
    if (room.phase !== 'playing') return;
    if (!Array.isArray(markedIndices)) return;

    const clean = [
      ...new Set(
        markedIndices.filter((i) => {
          if (!Number.isInteger(i) || i < 0 || i >= 25) return false;
          if (room.settings.freeCenter && i === 12) return true;
          const cellId = player.board[i];
          return Boolean(cellId && room.drawnIds.has(cellId));
        })
      ),
    ];
    if (room.settings.freeCenter && !clean.includes(12)) {
      clean.push(12);
    }
    player.markedIndices = clean;
  }

  sendPlayerChat(ws, { text: rawText } = {}) {
    const { room, player } = this.requirePlayer(ws);
    const text = String(rawText || '').replace(/\s+/g, ' ').trim().slice(0, 50);
    if (!text) return;
    const now = Date.now();
    if (player.lastChatAt && now - player.lastChatAt < 1800) {
      throw new Error('พิมพ์เร็วไปนิด รอสักครู่นะ');
    }
    player.lastChatAt = now;
    this.broadcastRaw(room, {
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

  teaseBoard(ws, { markedIndices } = {}) {
    const { room, player } = this.requirePlayer(ws);
    if (room.phase !== 'playing') {
      throw new Error('โชว์แผงยั่วเพื่อนได้เฉพาะตอนกำลังเล่นเกมนะ');
    }
    const now = Date.now();
    if (player.lastTeaseAt && now - player.lastTeaseAt < 5000) {
      throw new Error('เพิ่งโชว์แผงไป รอสัก 5 วินาทีค่อยยั่วเพื่อนใหม่นะ');
    }
    if (Array.isArray(markedIndices)) {
      this.updateMarks(ws, { markedIndices });
    }
    const markedSet = new Set(player.markedIndices);
    if (room.settings.freeCenter) markedSet.add(12);

    const lineInfos = WIN_LINES.map((line) => ({
      line,
      missing: line.filter((idx) => !markedSet.has(idx)),
    }));
    const minRemaining = Math.min(...lineInfos.map((l) => l.missing.length));
    const oneAwayCount = lineInfos.filter((l) => l.missing.length === 1).length;
    const zeroAwayCount = lineInfos.filter((l) => l.missing.length === 0).length;
    const hotInfos =
      minRemaining <= 2 ? lineInfos.filter((l) => l.missing.length === minRemaining) : [];
    const hotLines = hotInfos.map((l) => l.line);
    const hotLineCells = [...new Set(hotLines.flat())];
    const waitingCells = [...new Set(hotInfos.flatMap((l) => l.missing))];

    player.lastTeaseAt = now;
    this.broadcastRaw(room, {
      type: 'board_teased',
      tease: {
        playerId: player.id,
        name: player.name,
        avatar: player.avatar,
        avatarImage: player.avatarImage || null,
        freeCenter: Boolean(room.settings.freeCenter),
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

  claimBingo(ws, { markedIndices }) {
    const { room, player } = this.requirePlayer(ws);
    if (room.phase !== 'playing') {
      throw new Error('เกมยังไม่ได้เริ่มหรือมีผู้ชนะแล้ว');
    }

    if (Array.isArray(markedIndices)) {
      this.updateMarks(ws, { markedIndices });
    }
    const markedSet = new Set(player.markedIndices);
    if (room.settings.freeCenter) markedSet.add(12);

    // Check all 12 standard 1-line Bingo patterns
    let winningLine = null;
    let hasMarkedUnverifiedLine = false;

    for (const line of WIN_LINES) {
      const allMarked = line.every((idx) => markedSet.has(idx));
      if (!allMarked) continue;

      const allVerified = line.every((idx) => {
        if (room.settings.freeCenter && idx === 12) return true;
        const cellId = player.board[idx];
        return room.drawnIds.has(cellId);
      });

      if (allVerified) {
        winningLine = line;
        break;
      } else {
        hasMarkedUnverifiedLine = true;
      }
    }

    const boardLabels = player.board.map((id) =>
      id === 'FREE' ? 'FREE' : (room.poolMap.get(id)?.label ?? id)
    );

    if (!winningLine) {
      const reason = hasMarkedUnverifiedLine
        ? room.settings.mode === 'math'
          ? 'ยังไม่บิงโก! มีบางช่องที่ตัวเลขยังไม่ออกหรือคิดเลขคลาดเคลื่อน'
          : 'ยังไม่บิงโก! มีบางช่องที่คำ/ตัวเลขยังไม่ถูกสุ่มออก'
        : 'ยังไม่ครบ 1 แถว (ต้องเรียงครบ 5 ช่อง แนวนอน แนวตั้ง หรือแนวทแยง)';

      this.broadcastToRoom(room, {
        type: 'bingo_check_failed',
        attempt: {
          playerId: player.id,
          name: player.name,
          avatar: player.avatar,
          message: reason,
          board: boardLabels,
          markedIndices: [...markedSet],
          turnsPlayed: room.history.length,
        },
      });
      return;
    }

    // Verified winner!
    this.clearRoomTimers(room);
    room.phase = 'finished';
    room.turnState = 'idle';
    room.turnDeadlineAt = null;
    room.winner = {
      playerId: player.id,
      name: player.name,
      avatar: player.avatar,
      winningLine,
      winningLabels: winningLine.map((idx) => boardLabels[idx]),
      board: boardLabels,
      markedIndices: [...markedSet],
      turnsPlayed: room.history.length,
    };
    room.updatedAt = Date.now();

    this.broadcastRoomState(room, {
      type: 'bingo_won',
      winner: room.winner,
    });
  }

  async startNewRound(ws) {
    const { room, player } = this.requirePlayer(ws);
    if (room.hostId !== player.id) {
      throw new Error('เฉพาะหัวหน้าห้องเท่านั้นที่เริ่มรอบใหม่ได้');
    }

    this.clearRoomTimers(room);
    if (!Array.isArray(room.pool) || room.pool.length < 25) {
      room.pool = await this.buildPoolForMode(room.settings.mode, room.settings.customSheetId);
    }
    room.poolMap = new Map(room.pool.map((item) => [item.id, item]));
    room.phase = 'setup';
    room.drawDeck = [];
    room.drawnIds = new Set();
    room.history = [];
    room.lastMathOp = null;
    room.turnBag = [];
    room.turnState = 'idle';
    room.currentRollerId = null;
    room.turnDeadlineAt = null;
    room.winner = null;
    room.roundNumber += 1;
    room.updatedAt = Date.now();

    for (const p of room.players.values()) {
      if (Array.isArray(p.board) && p.board.length === 25) {
        const seen = new Set();
        p.board = p.board.map((cell, idx) => {
          if (room.settings.freeCenter && idx === 12) return 'FREE';
          if (!cell || cell === 'FREE' || !room.poolMap.has(cell) || seen.has(cell)) return null;
          seen.add(cell);
          return cell;
        });
      } else {
        p.board = this.createEmptyBoard(room.settings.freeCenter);
      }
      p.markedIndices = room.settings.freeCenter ? [12] : [];
      p.ready = false;
    }

    this.broadcastRoomState(room, {
      type: 'toast',
      level: 'success',
      message: `เริ่มรอบที่ ${room.roundNumber} แล้ว! คงแผงเดิมไว้ให้ทุกคน กด "พร้อมแล้ว!" เล่นต่อ หรือกดสุ่ม/แก้แผงใหม่ได้เลย`,
    });
  }

  handleDisconnect(ws) {
    const code = ws._roomCode;
    const playerId = ws._playerId;
    if (!code || !playerId) return;
    const room = this.rooms.get(code);
    if (!room) return;
    const player = room.players.get(playerId);
    if (!player) return;

    player.connected = false;
    player.ws = null;

    const connected = this.getConnectedPlayers(room);
    if (connected.length === 0) {
      this.clearRoomTimers(room);
      return;
    }

    // Reassign host if host disconnected
    if (room.hostId === playerId) {
      room.hostId = connected[0].id;
    }

    // If the current roller disconnected mid-turn, move to next roller smoothly
    if (room.phase === 'playing' && room.currentRollerId === playerId && room.turnState === 'waiting_roll') {
      this.scheduleNextTurnSelection(room, 800);
    }

    this.broadcastRoomState(room, {
      type: 'toast',
      level: 'info',
      message: `${player.name} ออกจากห้องแล้ว`,
    });
  }

  requirePlayer(ws) {
    const room = this.rooms.get(ws._roomCode);
    if (!room) throw new Error('ยังไม่ได้เชื่อมต่อเข้าห้อง');
    const player = room.players.get(ws._playerId);
    if (!player) throw new Error('ไม่พบข้อมูลผู้เล่นในห้อง');
    return { room, player };
  }

  getConnectedPlayers(room) {
    return [...room.players.values()].filter((p) => p.connected);
  }

  serializeHistoryEntry(room, entry) {
    const exposeAnswer =
      room.settings.mode !== 'math' ||
      room.settings.mathShowAnswerInHistory ||
      room.phase === 'finished';

    return {
      turn: entry.turn,
      display: entry.display,
      answer: exposeAnswer ? entry.answer : null,
      hint: room.settings.showEnglishHints ? entry.hint : '',
      op: entry.op,
      drawnByName: entry.drawnByName,
      drawnAt: entry.drawnAt,
    };
  }

  serializeRoom(room, forPlayerId) {
    const me = room.players.get(forPlayerId);
    return {
      code: room.code,
      hostId: room.hostId,
      phase: room.phase,
      roundNumber: room.roundNumber,
      settings: room.settings,
      pool: room.pool,
      remainingCount: room.drawDeck.length,
      drawnCount: room.history.length,
      drawnIds: [...room.drawnIds],
      history: room.history.map((e) => this.serializeHistoryEntry(room, e)),
      turnState: room.turnState,
      currentRollerId: room.currentRollerId,
      turnDeadlineAt: room.turnDeadlineAt,
      revealEndsAt: room.revealEndsAt || null,
      winner: room.winner,
      players: [...room.players.values()]
        .filter((p) => p.connected)
        .map((p) => ({
          id: p.id,
          name: p.name,
          avatar: p.avatar,
          avatarImage: p.avatarImage || null,
          ready: p.ready,
          isHost: p.id === room.hostId,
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

  sendToPlayer(player, payload) {
    if (player && player.ws && player.ws.readyState === 1) {
      player.ws.send(JSON.stringify(payload));
    }
  }

  broadcastToRoom(room, payload) {
    const raw = JSON.stringify(payload);
    for (const p of room.players.values()) {
      if (p.connected && p.ws && p.ws.readyState === 1) {
        p.ws.send(raw);
      }
    }
  }

  broadcastRoomState(room, extraEvent = null) {
    for (const p of room.players.values()) {
      if (p.connected && p.ws && p.ws.readyState === 1) {
        p.ws.send(
          JSON.stringify({
            type: 'room_state',
            room: this.serializeRoom(room, p.id),
          })
        );
        if (extraEvent) {
          p.ws.send(JSON.stringify(extraEvent));
        }
      }
    }
  }

  cleanupOldRooms() {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const hasConnected = this.getConnectedPlayers(room).length > 0;
      if (!hasConnected && now - room.updatedAt > 60 * 60 * 1000) {
        this.clearRoomTimers(room);
        this.rooms.delete(code);
      }
    }
  }
}

module.exports = { BingoGameManager, AVATARS };
