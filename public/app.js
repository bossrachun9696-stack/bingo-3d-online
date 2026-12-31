/**
 * BINGO 3D Online — Client Application
 * Dual 3D Themes (Dark Neon Glass 3D + Toybox 3D Bright), WebSocket multiplayer,
 * Google Sheets live vocabulary, strict no-duplicate board setup + 1-click auto-fill.
 */

(function () {
  const WIN_LINES = [
    [0, 1, 2, 3, 4], [5, 6, 7, 8, 9], [10, 11, 12, 13, 14], [15, 16, 17, 18, 19], [20, 21, 22, 23, 24],
    [0, 5, 10, 15, 20], [1, 6, 11, 16, 21], [2, 7, 12, 17, 22], [3, 8, 13, 18, 23], [4, 9, 14, 19, 24],
    [0, 6, 12, 18, 24], [4, 8, 12, 16, 20],
  ];

  const EXTRA_PATTERN_PRESETS = [
    { id: 'corners', name: '🔲 4 มุม', cells: [0, 4, 20, 24] },
    { id: 'diamond', name: '🔷 รูปเพชร', cells: [2, 10, 14, 22] },
    { id: 'plus', name: '➕ เครื่องหมาย +', cells: [2, 7, 10, 11, 12, 13, 14, 17, 22] },
    { id: 'big_x', name: '❌ กากบาท X', cells: [0, 4, 6, 8, 12, 16, 18, 20, 24] },
    {
      id: 'frame',
      name: '⬜ กรอบรอบนอก',
      cells: [0, 1, 2, 3, 4, 5, 9, 10, 14, 15, 19, 20, 21, 22, 23, 24],
    },
  ];

  const ASSIST_WAIT_MS = 30000;

  const AVATARS = ['👦', '👧', '🦊', '🐱', '🐶', '🐼', '🐰', '🦁', '🐸', '🤖', '🦄', '🐨'];

  const STAR_SVG = `
    <svg class="token-star-svg" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.2l2.9 6.2 6.8.8-5 4.7 1.3 6.8L12 17.4 6 20.7l1.3-6.8-5-4.7 6.8-.8L12 2.2z"/>
    </svg>
  `;

  // =========================================================================
  // APPLICATION STATE
  // =========================================================================
  const state = {
    ws: null,
    connected: false,
    pendingActions: [],
    theme: localStorage.getItem('bingo3d_theme') || 'neon',
    avatarIndex: Number(localStorage.getItem('bingo3d_avatar_idx')) || 0,
    avatarImage: localStorage.getItem('bingo3d_avatar_img') || null,
    customSheetId: localStorage.getItem('bingo3d_custom_sheet') || '',
    categories: null,

    // Lobby create settings
    selectedMode: 'numbers',
    turnMode: 'fair',
    turnSeconds: 0,
    mathDifficulty: 'all',
    extraPatterns: [],
    customPatterns: [],

    // In-room Host settings draft
    rsMode: 'numbers',
    rsTurnMode: 'fair',
    rsTurnSeconds: 0,
    rsMathDiff: 'all',
    rsExtraPatterns: [],
    rsCustomPatterns: [],

    // Pattern Builder working draft
    pbTarget: 'lobby',
    pbExtra: [],
    pbCustom: [],
    pbDrawCells: new Set(),

    // Active room state
    currentView: 'lobby',
    activeTour: null,
    playerId: null,
    room: null,
    serverClockOffsetMs: 0,
    localBoard: new Array(25).fill(null),
    localMarked: new Set(),
    selectedCellIndex: null,
    justPlacedSetupIdx: null,
    waveFlipIndices: null,
    justMarkedPlayIdx: null,
    justUnmarkedPlayIdx: null,
    hideUsedInPicker: false,
    pickerQuery: '',

    // Timers / Animations
    countdownInterval: null,
    assistInterval: null,
    rouletteInterval: null,
    lastTickSecond: null,
    lastDrawnTurnSeen: 0,

    // Live avatar chat & mini tease-board bubbles
    playerBubbles: new Map(),
    recentActivityOrder: [],

    // Web Vocabulary Manager state
    vocabTab: 'ภาษาไทย',
    vocabItems: [],
    vocabSearch: '',
    editingWord: null,
  };

  // =========================================================================
  // DOM REFERENCES
  // =========================================================================
  const $ = (id) => document.getElementById(id);

  const dom = {
    btnHome: $('btn-home'),
    topRoomPill: $('top-room-pill'),
    topRoomCode: $('top-room-code'),
    btnCopyTop: $('btn-copy-top'),
    btnRoomRules: $('btn-room-rules'),
    btnOpenHelp: $('btn-open-help'),
    btnOpenTheme: $('btn-open-theme'),
    themeChipLabel: $('theme-chip-label'),
    btnSound: $('btn-sound'),
    soundIcon: $('sound-icon'),

    // Views
    viewLobby: $('view-lobby'),
    viewSetup: $('view-setup'),
    viewPlay: $('view-play'),

    // Lobby
    btnCycleAvatar: $('btn-cycle-avatar'),
    lobbyAvatar: $('lobby-avatar'),
    inputNickname: $('input-nickname'),
    tabCreate: $('tab-create'),
    tabJoin: $('tab-join'),
    panelCreateBox: $('panel-create-box'),
    panelJoinBox: $('panel-join-box'),
    inputRoomCode: $('input-room-code'),
    btnJoinRoom: $('btn-join-room'),
    btnOpenVocab: $('btn-open-vocab'),
    btnRefreshSheets: $('btn-refresh-sheets'),
    modeGrid: $('mode-grid'),
    settingFreeCenter: $('setting-free-center'),
    segTurnMode: $('seg-turn-mode'),
    segTurnTimer: $('seg-turn-timer'),
    mathExtraSettings: $('math-extra-settings'),
    segMathDiff: $('seg-math-diff'),
    settingMathAnswer: $('setting-math-answer'),
    vocabExtraSettings: $('vocab-extra-settings'),
    settingVocabHint: $('setting-vocab-hint'),
    sheetStatusText: $('sheet-status-text'),
    sheetOpenLink: $('sheet-open-link'),
    btnCreateRoom: $('btn-create-room'),

    // Setup
    setupModeBadge: $('setup-mode-badge'),
    setupProgressText: $('setup-progress-text'),
    btnOpenRoomSettings: $('btn-open-room-settings'),
    btnCopyInvite: $('btn-copy-invite'),
    setupPlayersList: $('setup-players-list'),
    btnAutofill: $('btn-autofill'),
    autofillLabel: $('autofill-label'),
    btnClearBoard: $('btn-clear-board'),
    setupBoardGrid: $('setup-board-grid'),
    pickerTitle: $('picker-title'),
    pickerSubtitle: $('picker-subtitle'),
    pickerRemainingPill: $('picker-remaining-pill'),
    inputPickerSearch: $('input-picker-search'),
    btnToggleHideUsed: $('btn-toggle-hide-used'),
    pickerItemsGrid: $('picker-items-grid'),
    btnReadyToggle: $('btn-ready-toggle'),
    readyBtnText: $('ready-btn-text'),
    btnHostStart: $('btn-host-start'),

    // Play
    historyCountBadge: $('history-count-badge'),
    btnHistoryLeft: $('btn-history-left'),
    btnHistoryRight: $('btn-history-right'),
    historyRail: $('history-rail'),
    callerStage: $('caller-stage'),
    turnStatusPill: $('turn-status-pill'),
    turnCountdownText: $('turn-countdown-text'),
    timerBarFill: $('timer-bar-fill'),
    stageCage: $('stage-cage'),
    drawnMetaLine: $('drawn-meta-line'),
    drawnMainValue: $('drawn-main-value'),
    drawnHintLine: $('drawn-hint-line'),
    btnRollNow: $('btn-roll-now'),
    waitingRollerBanner: $('waiting-roller-banner'),
    btnHostSkip: $('btn-host-skip'),
    playBoardGrid: $('play-board-grid'),
    playAvatarsRow: $('play-avatars-row'),
    myAvatarMenu: $('my-avatar-menu'),
    btnActionChat: $('btn-action-chat'),
    btnActionTease: $('btn-action-tease'),
    quickChatBar: $('quick-chat-bar'),
    quickChatPresets: $('quick-chat-presets'),
    inputPlayChat: $('input-play-chat'),
    btnSendChat: $('btn-send-chat'),
    btnCloseChat: $('btn-close-chat'),
    btnClaimBingo: $('btn-claim-bingo'),

    // Modals
    modalTheme: $('modal-theme'),
    btnCloseTheme: $('btn-close-theme'),
    pickThemeNeon: $('pick-theme-neon'),
    pickThemeToybox: $('pick-theme-toybox'),
    inputCustomSheet: $('input-custom-sheet'),
    btnApplySheet: $('btn-apply-sheet'),

    modalProfile: $('modal-profile'),
    btnCloseProfile: $('btn-close-profile'),
    profilePreviewCircle: $('profile-preview-circle'),
    inputProfileFile: $('input-profile-file'),
    btnUploadPhoto: $('btn-upload-photo'),
    btnRemovePhoto: $('btn-remove-photo'),
    profileEmojiGrid: $('profile-emoji-grid'),

    modalRoomSettings: $('modal-room-settings'),
    btnCloseRs: $('btn-close-rs'),
    rsModeGrid: $('rs-mode-grid'),
    rsFreeCenter: $('rs-free-center'),
    rsTurnMode: $('rs-turn-mode'),
    rsTurnTimer: $('rs-turn-timer'),
    rsMathExtra: $('rs-math-extra'),
    rsMathDiff: $('rs-math-diff'),
    rsMathAnswer: $('rs-math-answer'),
    rsVocabExtra: $('rs-vocab-extra'),
    rsVocabHint: $('rs-vocab-hint'),
    btnSaveRs: $('btn-save-rs'),

    modalWinner: $('modal-winner'),
    winnerTrophy: $('winner-trophy'),
    winnerTitle: $('winner-title'),
    winnerSubtitle: $('winner-subtitle'),
    winnerStats: $('winner-stats'),
    winnerLineChips: $('winner-line-chips'),
    winnerMiniBoard: $('winner-mini-board'),
    btnNewRound: $('btn-new-round'),
    winnerWaitHost: $('winner-wait-host'),
    btnWinnerClose: $('btn-winner-close'),

    modalVocab: $('modal-vocab'),
    btnCloseVocab: $('btn-close-vocab'),
    vtabThai: $('vtab-thai'),
    vtabEnglish: $('vtab-english'),
    vtabThaiCount: $('vtab-thai-count'),
    vtabEngCount: $('vtab-eng-count'),
    formAddVocab: $('form-add-vocab'),
    inputNewWord: $('input-new-word'),
    inputNewHint: $('input-new-hint'),
    btnAddVocab: $('btn-add-vocab'),
    inputVocabSearch: $('input-vocab-search'),
    vocabTotalPill: $('vocab-total-pill'),
    vocabList: $('vocab-list'),

    modalHelp: $('modal-help'),
    btnCloseHelp: $('btn-close-help'),
    btnHelpOk: $('btn-help-ok'),
    btnReplayTour: $('btn-replay-tour'),

    tourLayer: $('tour-layer'),
    tourHighlight: $('tour-highlight'),
    tourTooltip: $('tour-tooltip'),
    tourArrow: $('tour-arrow'),
    tourStepBadge: $('tour-step-badge'),
    tourTitle: $('tour-title'),
    tourDesc: $('tour-desc'),
    btnTourSkip: $('btn-tour-skip'),
    btnTourNext: $('btn-tour-next'),

    btnLobbyPatterns: $('btn-lobby-patterns'),
    lobbyPatternsSummary: $('lobby-patterns-summary'),
    btnRsPatterns: $('btn-rs-patterns'),
    rsPatternsSummary: $('rs-patterns-summary'),

    modalPatternBuilder: $('modal-pattern-builder'),
    btnClosePb: $('btn-close-pb'),
    pbPresetsGrid: $('pb-presets-grid'),
    pbDrawGrid: $('pb-draw-grid'),
    pbDrawCount: $('pb-draw-count'),
    btnPbClearDraw: $('btn-pb-clear-draw'),
    inputPbName: $('input-pb-name'),
    btnPbAddCustom: $('btn-pb-add-custom'),
    pbCustomList: $('pb-custom-list'),
    btnPbDone: $('btn-pb-done'),

    modalRoomRules: $('modal-room-rules'),
    btnCloseRules: $('btn-close-rules'),
    rulesRoomSubtitle: $('rules-room-subtitle'),
    rulesMetaChips: $('rules-meta-chips'),
    rulesPatternsGallery: $('rules-patterns-gallery'),
    rulesBulletsList: $('rules-bullets-list'),
    btnRulesConfirm: $('btn-rules-confirm'),

    toastContainer: $('toast-container'),
  };

  // =========================================================================
  // TOASTS & UTILITIES
  // =========================================================================
  function showToast(message, level = 'info', duration = 3200) {
    const el = document.createElement('div');
    el.className = `toast ${level}`;
    el.textContent = message;
    dom.toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, duration);
  }

  function applyTheme(themeName) {
    const valid = themeName === 'toybox' ? 'toybox' : 'neon';
    state.theme = valid;
    document.body.setAttribute('data-theme', valid);
    localStorage.setItem('bingo3d_theme', valid);
    dom.themeChipLabel.textContent = valid === 'neon' ? 'Neon 3D' : 'Toybox 3D';
    dom.pickThemeNeon.classList.toggle('active', valid === 'neon');
    dom.pickThemeToybox.classList.toggle('active', valid === 'toybox');
  }

  function updateSoundUI() {
    dom.soundIcon.textContent = window.BingoSound.muted ? '🔇' : '🔊';
  }

  function switchView(viewName) {
    const changed = state.currentView !== viewName;
    state.currentView = viewName;
    dom.viewLobby.classList.toggle('active', viewName === 'lobby');
    dom.viewSetup.classList.toggle('active', viewName === 'setup');
    dom.viewPlay.classList.toggle('active', viewName === 'play');
    const inRoom = viewName !== 'lobby';
    dom.btnHome.classList.toggle('hidden', !inRoom);
    dom.topRoomPill.classList.toggle('hidden', !inRoom);
    dom.btnRoomRules.classList.toggle('hidden', !inRoom);
    if (changed) {
      if (state.activeTour) closeTour(false);
      maybeAutoStartTour(viewName);
    }
  }

  function getModeLabel(mode) {
    if (mode === 'numbers') return '🔢 ตัวเลข 1–75';
    if (mode === 'math') return '🧮 คิดเลข + − × ÷ (ประถม)';
    if (mode && mode.startsWith('sheet:')) return `📚 ${mode.slice(6)}`;
    return mode || 'BINGO 75';
  }

  function getWordSizeClass(label) {
    const len = String(label || '').length;
    if (len <= 3) return '';
    if (len <= 7) return 'word-md';
    return 'word-sm';
  }

  async function copyInviteLink() {
    if (!state.room) return;
    const url = `${window.location.origin}/?room=${state.room.code}`;
    const text = `มาเล่น BINGO 3D กัน! รหัสห้อง: ${state.room.code}\n${url}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast(`คัดลอกลิงก์ห้อง ${state.room.code} แล้ว ส่งให้เพื่อนได้เลย!`, 'success');
    } catch {
      prompt('คัดลอกลิงก์ด้านล่างส่งให้เพื่อน:', text);
    }
  }

  // =========================================================================
  // CONFETTI CELEBRATION
  // =========================================================================
  function launchConfetti() {
    const canvas = $('confetti-canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors = ['#fde047', '#f59e0b', '#38bdf8', '#ff85e4', '#34d399', '#fb7185', '#ffffff'];
    const pieces = Array.from({ length: 130 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * canvas.height * 0.4,
      w: 7 + Math.random() * 7,
      h: 5 + Math.random() * 9,
      vx: (Math.random() - 0.5) * 5,
      vy: 3 + Math.random() * 5.5,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.2,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));

    let frame = 0;
    function step() {
      frame++;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = 0;
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.08;
        p.rot += p.vrot;
        if (p.y < canvas.height + 30) alive++;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (alive > 0 && frame < 240) {
        requestAnimationFrame(step);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    requestAnimationFrame(step);
  }

  // =========================================================================
  // WEBSOCKET CONNECTION (PER-ROOM DURABLE OBJECT / NODE ROUTING)
  // =========================================================================
  function disconnectRoomWS() {
    state.intentionalClose = true;
    state.connected = false;
    state.pendingActions = [];
    if (state.ws) {
      try {
        state.ws.close(1000, 'Leave room');
      } catch {
        // ignore
      }
      state.ws = null;
    }
  }

  function connectRoomWS(roomCode, playerId) {
    disconnectRoomWS();
    state.intentionalClose = false;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws/${encodeURIComponent(roomCode)}?playerId=${encodeURIComponent(playerId)}`;
    const ws = new WebSocket(url);
    state.ws = ws;

    ws.addEventListener('open', () => {
      state.connected = true;
      while (state.pendingActions.length > 0) {
        ws.send(JSON.stringify(state.pendingActions.shift()));
      }
    });

    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      handleServerMessage(msg);
    });

    ws.addEventListener('close', () => {
      state.connected = false;
      if (!state.intentionalClose && state.room && state.playerId) {
        const code = state.room.code;
        const pid = state.playerId;
        setTimeout(() => {
          if (!state.intentionalClose && !state.connected && state.room?.code === code) {
            connectRoomWS(code, pid);
          }
        }, 1800);
      }
    });
  }

  function sendWS(payload) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify(payload));
    } else if (state.room && state.playerId) {
      state.pendingActions.push(payload);
      if (!state.ws || state.ws.readyState === WebSocket.CLOSED) {
        connectRoomWS(state.room.code, state.playerId);
      }
    }
  }

  // =========================================================================
  // GOOGLE SHEETS CATEGORIES LOADER
  // =========================================================================
  async function loadCategories(forceRefresh = false) {
    dom.sheetStatusText.textContent = '📊 กำลังซิงก์คำศัพท์จาก Google Sheets...';
    try {
      const qs = new URLSearchParams();
      if (forceRefresh) qs.set('refresh', '1');
      if (state.customSheetId) qs.set('sheetId', state.customSheetId);
      const res = await fetch(`/api/categories?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'โหลดข้อมูลไม่สำเร็จ');

      state.categories = data;
      dom.sheetOpenLink.href = data.sheetUrl;
      const sourceLabel =
        data.source === 'web-vocab'
          ? 'คลังคำศัพท์พร้อมแก้ไขได้จากหน้าเว็บ'
          : data.source === 'gsheets-cli'
          ? 'เชื่อมต่อ Google Sheets สดแล้ว'
          : data.source === 'google-public'
          ? 'โหลดจาก Google Sheets แล้ว'
          : 'ใช้คลังคำศัพท์ประถมในระบบ';
      dom.sheetStatusText.textContent = `📊 ${sourceLabel} (${data.sheetTabs.length} หมวดคำศัพท์)`;
      renderModeGrid();
      if (forceRefresh) {
        showToast('ซิงก์คำศัพท์ล่าสุดจาก Google Sheets เรียบร้อย!', 'success');
      }
    } catch (err) {
      dom.sheetStatusText.textContent = `⚠️ ${err.message}`;
    }
  }

  function renderModeGrid() {
    const cards = [
      {
        id: 'numbers',
        icon: '🎱',
        title: 'ตัวเลข 1–75',
        sub: 'บิงโกคลาสสิก 75 ตัว',
        accent: 'cyan',
        disabled: false,
      },
      {
        id: 'math',
        icon: '🧮',
        title: 'คิดเลข + − × ÷',
        sub: 'ระดับประถม (ตอบ 1–75)',
        accent: 'gold',
        disabled: false,
      },
    ];

    const tabs = state.categories?.sheetTabs || [
      { id: 'sheet:ภาษาไทย', tabName: 'ภาษาไทย', count: 110, ready: true },
      { id: 'sheet:English', tabName: 'English', count: 110, ready: true },
    ];

    tabs.forEach((tab, idx) => {
      const isThai = tab.tabName.includes('ไทย');
      const isEng = tab.tabName.toLowerCase().includes('eng');
      cards.push({
        id: tab.id,
        icon: isThai ? '📖' : isEng ? '🔤' : '✨',
        title: isThai ? 'คำศัพท์ไทย' : tab.tabName,
        sub: tab.ready
          ? `ประถม • คลัง ${tab.count} คำ`
          : `⚠️ มี ${tab.count} คำ (ต้อง ≥75)`,
        accent: idx % 2 === 0 ? 'emerald' : 'purple',
        disabled: !tab.ready,
      });
    });

    dom.modeGrid.innerHTML = '';
    for (const c of cards) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mode-card${state.selectedMode === c.id ? ' selected' : ''}`;
      btn.dataset.accent = c.accent;
      btn.disabled = c.disabled;
      btn.innerHTML = `
        <span class="mode-check">✓</span>
        <span class="mode-icon">${c.icon}</span>
        <span class="mode-title">${c.title}</span>
        <span class="mode-sub">${c.sub}</span>
      `;
      btn.addEventListener('click', () => {
        window.BingoSound.playPop();
        state.selectedMode = c.id;
        renderModeGrid();
        updateExtraSettingsVisibility();
      });
      dom.modeGrid.appendChild(btn);
    }
    updateExtraSettingsVisibility();
  }

  function updateExtraSettingsVisibility() {
    dom.mathExtraSettings.classList.toggle('hidden', state.selectedMode !== 'math');
    dom.vocabExtraSettings.classList.toggle('hidden', !state.selectedMode.startsWith('sheet:'));
  }

  // =========================================================================
  // SERVER MESSAGE HANDLER
  // =========================================================================
  function handleServerMessage(msg) {
    switch (msg.type) {
      case 'error':
        window.BingoSound.playError();
        showToast(msg.message, 'error');
        break;

      case 'toast':
        showToast(msg.message, msg.level || 'info');
        break;

      case 'joined_room':
        state.playerId = msg.playerId;
        state.lastDrawnTurnSeen = 0;
        syncRoomState(msg.room, true);
        break;

      case 'room_state':
        syncRoomState(msg.room, false);
        break;

      case 'game_started':
        window.BingoSound.playDrawReveal();
        if (msg.autoFilledNames && msg.autoFilledNames.length > 0) {
          showToast(`เริ่มเกมแล้ว! (ระบบสุ่มเติมช่องให้ ${msg.autoFilledNames.join(', ')})`, 'info');
        } else {
          showToast('🚀 เริ่มเกมบิงโกแล้ว! เตรียมลุ้นว่าใครจะได้กดสุ่มคนแรก', 'success');
        }
        break;

      case 'settings_updated':
        if (msg.resetBoards && state.room?.me?.board) {
          state.localBoard = [...state.room.me.board];
          state.localMarked = new Set(state.room.settings.freeCenter ? [12] : []);
          state.selectedCellIndex = findFirstEmptyCell(state.localBoard, state.room.settings.freeCenter);
          renderSetupView();
        }
        if (msg.rulesChanged && state.room && state.room.hostId !== state.playerId) {
          showRoomRulesModal(state.room, true);
        }
        showToast(msg.message || '⚙️ อัปเดตการตั้งค่าห้องแล้ว!', 'info', 3000);
        break;

      case 'turn_selecting':
        runRollerRouletteAnimation(msg.candidates, msg.chosenPlayerName, msg.chosenPlayerAvatar);
        break;

      case 'turn_ready':
        stopRouletteAnimation();
        if (msg.currentRollerId === state.playerId) {
          window.BingoSound.playYourTurn();
        }
        renderPlayStage();
        renderPlayAvatars();
        break;

      case 'item_rolling':
        stopRouletteAnimation();
        window.BingoSound.playPop();
        renderPlayStage(false);
        break;

      case 'item_drawn':
        stopRouletteAnimation();
        window.BingoSound.playDrawReveal();
        dom.stageCage.classList.remove('is-spinning');
        renderPlayHistory(true);
        renderPlayStage(true);
        renderPlayBoard();
        break;

      case 'bingo_rejected':
        window.BingoSound.playError();
        showToast(msg.message, 'warning', 4500);
        break;

      case 'bingo_check_failed':
        window.BingoSound.playError();
        showBingoCheckFailedModal(msg.attempt);
        break;

      case 'chat_bubble':
        if (msg.chat?.playerId) {
          window.BingoSound.playPop();
          setPlayerBubble(msg.chat.playerId, 'chat', msg.chat, 6500);
        }
        break;

      case 'board_teased':
        if (msg.tease?.playerId) {
          window.BingoSound.playStamp();
          setPlayerBubble(msg.tease.playerId, 'tease', msg.tease, 4000);
        }
        break;

      case 'bingo_won':
        window.BingoSound.playBingoFanfare();
        launchConfetti();
        showWinnerModal(msg.winner);
        break;

      default:
        break;
    }
  }

  function syncRoomState(room, isFreshJoin) {
    const prevPhase = state.room?.phase;
    const prevRound = state.room?.roundNumber;
    const prevMode = state.room?.settings?.mode;
    const prevFree = state.room?.settings?.freeCenter;
    if (typeof room.serverNow === 'number') {
      state.serverClockOffsetMs = room.serverNow - Date.now();
    }
    state.room = room;
    dom.topRoomCode.textContent = room.code;

    // Sync local board when joining, starting a new round, entering playing, or Host changing mode/FREE
    if (
      isFreshJoin ||
      prevRound !== room.roundNumber ||
      (prevPhase === 'setup' && room.phase === 'playing') ||
      (room.phase === 'setup' && (prevMode !== room.settings.mode || prevFree !== room.settings.freeCenter)) ||
      (room.phase === 'setup' && !state.localBoard.some((c) => c && c !== 'FREE') && room.me?.board)
    ) {
      state.localBoard = [...(room.me?.board || new Array(25).fill(null))];
      state.localMarked = new Set(room.me?.markedIndices || (room.settings.freeCenter ? [12] : []));
      state.selectedCellIndex = findFirstEmptyCell(state.localBoard, room.settings.freeCenter);
    }

    if (room.phase === 'setup') {
      if (prevPhase && prevPhase !== 'setup') clearAllPlayerBubbles();
      dom.modalWinner.classList.add('hidden');
      switchView('setup');
      renderSetupView();
    } else if (room.phase === 'playing') {
      // Keep the private failed-BINGO check modal open until the player taps Close manually
      const isShowingFailedCheck =
        !dom.modalWinner.classList.contains('hidden') &&
        Boolean(dom.modalWinner.querySelector('.winner-card')?.classList.contains('is-check-failed'));
      if (!isShowingFailedCheck) {
        dom.modalWinner.classList.add('hidden');
      }
      dom.modalRoomSettings.classList.add('hidden');
      switchView('play');
      renderPlayHistory(room.history.length > state.lastDrawnTurnSeen);
      state.lastDrawnTurnSeen = room.history.length;
      renderPlayStage(false);
      renderPlayBoard();
      renderPlayAvatars();
    } else if (room.phase === 'finished') {
      switchView('play');
      renderPlayHistory(false);
      renderPlayStage(false);
      renderPlayBoard();
      renderPlayAvatars();
      if (room.winner && prevPhase !== 'finished') {
        showWinnerModal(room.winner);
      }
    }
  }

  // =========================================================================
  // VIEW 2: BOARD SETUP RENDER & INTERACTIONS
  // =========================================================================
  function findFirstEmptyCell(board, freeCenter) {
    for (let i = 0; i < 25; i++) {
      if (freeCenter && i === 12) continue;
      if (!board[i]) return i;
    }
    return null;
  }

  function getPoolItemById(id) {
    if (!state.room || !id || id === 'FREE') return null;
    return state.room.pool.find((item) => item.id === id) || null;
  }

  function getUsedIdSet() {
    return new Set(state.localBoard.filter((id) => id && id !== 'FREE'));
  }

  function renderSetupView() {
    const room = state.room;
    if (!room) return;
    const required = room.settings.freeCenter ? 24 : 25;
    const usedSet = getUsedIdSet();
    const filled = usedSet.size;
    const isHost = room.hostId === state.playerId;
    const meReady = Boolean(room.me?.ready);

    dom.setupModeBadge.textContent = `${getModeLabel(room.settings.mode)} • รอบที่ ${room.roundNumber}`;
    dom.setupProgressText.textContent = `จัดกระดานแล้ว ${filled} / ${required} ช่อง ${
      filled === required ? '✅ ครบแล้ว!' : '(เลือกเองหรือกดสุ่มลงทุกช่องได้เลย)'
    }`;
    dom.btnOpenRoomSettings.classList.toggle('hidden', !isHost);

    // Update Auto-Fill button label smartly
    if (filled === 0) {
      dom.autofillLabel.textContent = 'สุ่มลงทุกช่องเลย!';
    } else if (filled < required) {
      dom.autofillLabel.textContent = `สุ่มเติมอีก ${required - filled} ช่องที่เหลือ!`;
    } else {
      dom.autofillLabel.textContent = 'สุ่มจัดกระดานใหม่ทั้งหมด!';
    }

    // Players list (supports custom profile photos!)
    dom.setupPlayersList.innerHTML = '';
    for (const p of room.players) {
      const chip = document.createElement('div');
      chip.className = `player-status-chip${p.ready ? ' is-ready' : ''}`;
      const avatarEl = renderAvatarHtml(p.avatar, p.avatarImage, 'chip-avatar-photo');
      chip.innerHTML = `
        <span>${avatarEl}</span>
        <span>${escapeHtml(p.name)}${p.isHost ? ' 👑' : ''}</span>
        <span>${p.ready ? '✓ พร้อม' : `${p.filledCount}/${required}`}</span>
      `;
      dom.setupPlayersList.appendChild(chip);
    }

    // 5x5 Setup Board (with True 3D Gold-Edged Slabs + Comet Wave & Burst FX)
    const SLAB_3D_HTML =
      '<span class="tile-3d-slab" aria-hidden="true"><span class="slab-back"></span><span class="slab-edge-r"></span><span class="slab-edge-l"></span></span>';
    const getNeighborGlowClass = (centerIdx, idx) => {
      if (centerIdx === null || centerIdx === undefined || centerIdx === idx) return '';
      const cr = Math.floor(centerIdx / 5);
      const cc = centerIdx % 5;
      const r = Math.floor(idx / 5);
      const c = idx % 5;
      if (r === cr - 1 && c === cc) return 'neighbor-glow-bottom';
      if (r === cr + 1 && c === cc) return 'neighbor-glow-top';
      if (r === cr && c === cc - 1) return 'neighbor-glow-right';
      if (r === cr && c === cc + 1) return 'neighbor-glow-left';
      return '';
    };

    const placedIdx = state.justPlacedSetupIdx;
    const waveSet = state.waveFlipIndices;
    state.justPlacedSetupIdx = null;
    state.waveFlipIndices = null;
    let placedTileEl = null;

    dom.setupBoardGrid.innerHTML = '';
    for (let i = 0; i < 25; i++) {
      const cellId = state.localBoard[i];
      const isFree = room.settings.freeCenter && i === 12;
      const row = Math.floor(i / 5);
      const col = i % 5;
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = `bingo-tile col-${col}`;

      if (isFree) {
        tile.classList.add('is-free');
        tile.disabled = true;
        tile.innerHTML = `
          <span class="tile-label">FREE</span>
          <span class="tile-token">${STAR_SVG}<span class="token-mini-text">FREE</span></span>
        `;
      } else if (!cellId) {
        tile.classList.add('is-empty');
        if (state.selectedCellIndex === i) tile.classList.add('is-selected');
        tile.textContent = '+';
        tile.addEventListener('click', () => {
          window.BingoSound.playPop();
          state.selectedCellIndex = i;
          renderSetupView();
        });
      } else {
        const item = getPoolItemById(cellId);
        const label = item ? item.label : cellId;
        const sizeCls = getWordSizeClass(label);
        if (sizeCls) tile.classList.add(sizeCls);
        if (state.selectedCellIndex === i) tile.classList.add('is-selected');
        if (waveSet && waveSet.has(i)) {
          tile.classList.add('anim-wave-flip');
          tile.style.setProperty('--wave-delay', `${(row + col) * 42}ms`);
        } else if (placedIdx === i) {
          tile.classList.add('anim-3d-place');
          placedTileEl = tile;
        }
        const nGlow = getNeighborGlowClass(placedIdx, i);
        if (nGlow) tile.classList.add(nGlow);
        tile.innerHTML = `${SLAB_3D_HTML}<span class="tile-label">${escapeHtml(label)}</span>`;
        tile.title = 'แตะเพื่อเลือกเปลี่ยน หรือแตะซ้ำเพื่อลบออก';
        tile.addEventListener('click', () => {
          window.BingoSound.playPop();
          if (state.selectedCellIndex === i) {
            // Tapping already-selected filled cell clears it so item returns to pool
            state.localBoard[i] = null;
            pushBoardUpdate(false);
          } else {
            state.selectedCellIndex = i;
          }
          renderSetupView();
        });
      }
      dom.setupBoardGrid.appendChild(tile);
    }

    const setupFrameEl = dom.setupBoardGrid.closest('.board-frame');
    if (waveSet && waveSet.size > 0 && window.BingoFX3D) {
      requestAnimationFrame(() => window.BingoFX3D.playWaveComet(setupFrameEl));
    } else if (placedTileEl && window.BingoFX3D) {
      requestAnimationFrame(() => window.BingoFX3D.playTileBurst(setupFrameEl, placedTileEl, 'gold'));
    }

    // Picker Tray (Strict No-Duplicate)
    const isVocab = room.settings.mode.startsWith('sheet:');
    dom.pickerItemsGrid.classList.toggle('vocab-grid', isVocab);
    dom.pickerTitle.textContent = isVocab
      ? 'เลือกคำศัพท์ใส่ช่อง (ห้ามซ้ำ)'
      : 'เลือกตัวเลข 1–75 ใส่ช่อง (ห้ามซ้ำ)';
    dom.pickerRemainingPill.textContent = `ยังไม่ใช้ ${75 - filled}/75`;
    dom.btnToggleHideUsed.classList.toggle('active', state.hideUsedInPicker);

    const q = state.pickerQuery.trim().toLowerCase();
    dom.pickerItemsGrid.innerHTML = '';

    for (const item of room.pool) {
      const isUsed = usedSet.has(item.id);
      if (state.hideUsedInPicker && isUsed) continue;
      if (q && !item.label.toLowerCase().includes(q) && !(item.hint || '').toLowerCase().includes(q)) {
        continue;
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `picker-chip${isUsed ? ' is-used' : ''}`;
      btn.disabled = isUsed;
      btn.textContent = isUsed ? `${item.label} ✓` : item.label;
      btn.addEventListener('click', () => placeItemIntoSelectedCell(item.id));
      dom.pickerItemsGrid.appendChild(btn);
    }

    // Ready & Host Start buttons
    dom.btnReadyToggle.disabled = filled < required && !meReady;
    if (meReady) {
      dom.btnReadyToggle.classList.remove('cta-emerald');
      dom.btnReadyToggle.classList.add('btn-ghost-small');
      dom.readyBtnText.textContent = '✓ พร้อมแล้ว (กดเพื่อแก้ไขกระดาน)';
    } else {
      dom.btnReadyToggle.classList.add('cta-emerald');
      dom.btnReadyToggle.classList.remove('btn-ghost-small');
      dom.readyBtnText.textContent =
        filled < required
          ? `เลือกให้ครบ ${required} ช่องก่อน (ขาด ${required - filled})`
          : '✓ พร้อมแล้ว! (READY)';
    }

    const readyCount = room.players.filter((p) => p.ready).length;
    dom.btnHostStart.classList.toggle('hidden', !isHost);
    if (isHost) {
      dom.btnHostStart.innerHTML =
        readyCount === room.players.length
          ? `<span>🚀 เริ่มเกมเลย! (พร้อมครบ ${readyCount}/${room.players.length} คน)</span>`
          : `<span>🚀 เริ่มเกมเลย! (พร้อมแล้ว ${readyCount}/${room.players.length} คน)</span>`;
    }
  }

  function placeItemIntoSelectedCell(itemId) {
    const room = state.room;
    if (!room) return;
    // Strict no-duplicate guard
    if (getUsedIdSet().has(itemId)) {
      window.BingoSound.playError();
      showToast('คำหรือตัวเลขนี้ถูกใส่ลงกระดานแล้ว ห้ามใส่ซ้ำกัน!', 'warning');
      return;
    }

    let targetIdx = state.selectedCellIndex;
    if (targetIdx === null || (room.settings.freeCenter && targetIdx === 12)) {
      targetIdx = findFirstEmptyCell(state.localBoard, room.settings.freeCenter);
    }
    if (targetIdx === null) {
      showToast('กระดานเต็มแล้ว! แตะช่องที่ต้องการเปลี่ยนบนกระดานก่อนนะ', 'info');
      return;
    }

    window.BingoSound.playTileFlip();
    state.localBoard[targetIdx] = itemId;
    state.justPlacedSetupIdx = targetIdx;
    state.selectedCellIndex = findFirstEmptyCell(state.localBoard, room.settings.freeCenter);
    pushBoardUpdate(false);
    renderSetupView();
  }

  function handleAutoFillBoard() {
    const room = state.room;
    if (!room) return;
    const freeCenter = room.settings.freeCenter;
    const required = freeCenter ? 24 : 25;
    const currentUsed = getUsedIdSet();

    // If board is already full, reshuffle the entire board cleanly; otherwise fill only empty slots!
    let nextBoard = [...state.localBoard];
    const isFullReshuffle = currentUsed.size >= required;
    if (isFullReshuffle) {
      nextBoard = new Array(25).fill(null);
      if (freeCenter) nextBoard[12] = 'FREE';
    }

    const used = new Set(nextBoard.filter((id) => id && id !== 'FREE'));
    const available = room.pool.map((i) => i.id).filter((id) => !used.has(id));
    // Fisher-Yates shuffle
    for (let i = available.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [available[i], available[j]] = [available[j], available[i]];
    }

    const waveIndices = new Set();
    let k = 0;
    for (let i = 0; i < 25; i++) {
      if (freeCenter && i === 12) {
        nextBoard[i] = 'FREE';
        continue;
      }
      if (!nextBoard[i]) {
        nextBoard[i] = available[k++];
        waveIndices.add(i);
      }
    }

    window.BingoSound.playWaveShuffle();
    state.localBoard = nextBoard;
    state.waveFlipIndices = waveIndices;
    state.selectedCellIndex = null;
    pushBoardUpdate(false);
    renderSetupView();
    showToast('🎲 สุ่มลงกระดานครบทุกช่องเรียบร้อย (ไม่ซ้ำกันแน่นอน)!', 'success', 2200);
  }

  function handleClearBoard() {
    const room = state.room;
    if (!room) return;
    window.BingoSound.playUnstamp();
    state.localBoard = new Array(25).fill(null);
    if (room.settings.freeCenter) state.localBoard[12] = 'FREE';
    state.selectedCellIndex = 0;
    pushBoardUpdate(false);
    renderSetupView();
  }

  function pushBoardUpdate(readyFlag) {
    sendWS({
      type: 'update_board',
      board: state.localBoard,
      ready: readyFlag,
    });
  }

  // =========================================================================
  // VIEW 3: LIVE GAMEPLAY RENDER & INTERACTIONS
  // =========================================================================
  function renderPlayHistory(scrollToEnd = false) {
    const room = state.room;
    if (!room) return;

    dom.historyCountBadge.textContent = `${room.history.length} / 75`;
    if (room.history.length === 0) {
      dom.historyRail.innerHTML =
        '<div class="history-empty">ยังไม่มีรายการสุ่ม — เตรียมกดสุ่มตาแรกเลย!</div>';
      return;
    }

    dom.historyRail.innerHTML = '';
    room.history.forEach((entry, idx) => {
      const isLatest = idx === room.history.length - 1;
      const card = document.createElement('div');
      card.className = `history-card${isLatest ? ' is-latest' : ''}`;
      const subText =
        room.settings.mode === 'math' && entry.answer
          ? `= ${entry.answer}`
          : entry.hint
          ? entry.hint
          : '';
      card.innerHTML = `
        <span class="hc-num">#${entry.turn}</span>
        <span class="hc-val">${escapeHtml(entry.display)}</span>
        ${subText ? `<span class="hc-sub">${escapeHtml(subText)}</span>` : ''}
      `;
      dom.historyRail.appendChild(card);
    });

    if (scrollToEnd) {
      requestAnimationFrame(() => {
        dom.historyRail.scrollLeft = dom.historyRail.scrollWidth;
      });
    }
  }

  function renderAvatarHtml(avatar, avatarImage, imgClass = 'avatar-photo') {
    if (avatarImage && /^data:image\//.test(avatarImage)) {
      return `<img src="${avatarImage}" alt="profile" class="${imgClass}" />`;
    }
    return escapeHtml(avatar || '👦');
  }

  function renderLobbyAvatar() {
    dom.lobbyAvatar.innerHTML = renderAvatarHtml(
      AVATARS[state.avatarIndex % AVATARS.length],
      state.avatarImage,
      'avatar-photo'
    );
  }

  function runRollerRouletteAnimation(candidates, chosenName, chosenAvatar) {
    stopRouletteAnimation();
    dom.stageCage.classList.add('is-spinning');
    dom.callerStage.classList.remove('is-my-turn', 'is-rolling');
    dom.btnRollNow.classList.add('hidden');
    dom.btnHostSkip.classList.add('hidden');
    dom.waitingRollerBanner.classList.remove('hidden');
    dom.waitingRollerBanner.textContent = '🎲 กำลังสุ่มชื่อคนกดสุ่มตาถัดไป (ดูเลขเดิมและกดติ๊กกระดานได้เลย)';
    dom.turnStatusPill.textContent = '🎯 กำลังสุ่มชื่อคนกด...';

    const list =
      candidates && candidates.length > 0
        ? candidates
        : [{ name: chosenName, avatar: chosenAvatar, avatarImage: null }];
    let step = 0;
    state.rouletteInterval = setInterval(() => {
      const p = list[step % list.length];
      dom.turnStatusPill.innerHTML = `🎯 สุ่มคนกด: ${renderAvatarHtml(p.avatar, p.avatarImage, 'chip-avatar-photo')} ${escapeHtml(p.name)}`;
      window.BingoSound.playRouletteTick();
      step++;
    }, 160);
  }

  function stopRouletteAnimation() {
    if (state.rouletteInterval) {
      clearInterval(state.rouletteInterval);
      state.rouletteInterval = null;
    }
  }

  function renderPlayStage(animatePop = false) {
    const room = state.room;
    if (!room) return;

    const latest = room.history[room.history.length - 1] || null;
    const roller = room.players.find((p) => p.id === room.currentRollerId);
    const isMyTurn = room.turnState === 'waiting_roll' && room.currentRollerId === state.playerId;
    const isRolling = room.turnState === 'rolling';
    const isHost = room.hostId === state.playerId;

    dom.callerStage.classList.toggle('is-my-turn', isMyTurn);
    dom.callerStage.classList.toggle('is-rolling', isRolling);

    // ALWAYS keep the last drawn value visible so players can check calmly!
    if (latest) {
      dom.drawnMetaLine.textContent = `ล่าสุด #${latest.turn} • กดสุ่มโดย ${latest.drawnByName}`;
      dom.drawnMainValue.textContent =
        room.settings.mode === 'math' ? `${latest.display} = ?` : latest.display;
      if (animatePop) {
        dom.drawnMainValue.classList.remove('pop-anim');
        void dom.drawnMainValue.offsetWidth;
        dom.drawnMainValue.classList.add('pop-anim');
      }
      if (latest.hint) {
        dom.drawnHintLine.textContent = `💡 ความหมาย: ${latest.hint}`;
        dom.drawnHintLine.classList.remove('hidden');
      } else if (room.settings.mode === 'math' && latest.answer) {
        dom.drawnHintLine.textContent = `เฉลย: ${latest.answer}`;
        dom.drawnHintLine.classList.remove('hidden');
      } else {
        dom.drawnHintLine.classList.add('hidden');
      }
    } else {
      dom.drawnMetaLine.textContent = `รอบที่ ${room.roundNumber} • ${getModeLabel(room.settings.mode)}`;
      dom.drawnMainValue.textContent = 'พร้อมสุ่มตาแรก!';
      dom.drawnHintLine.classList.add('hidden');
    }

    if (room.phase === 'finished') {
      dom.turnStatusPill.textContent = '🏆 จบเกมแล้ว!';
      dom.btnRollNow.classList.add('hidden');
      dom.btnHostSkip.classList.add('hidden');
      dom.waitingRollerBanner.classList.remove('hidden');
      dom.waitingRollerBanner.textContent = `ผู้ชนะคือ ${room.winner?.name || ''}!`;
      dom.stageCage.classList.remove('is-spinning');
      stopCountdownLoop();
      return;
    }

    if (room.turnState === 'rolling') {
      dom.stageCage.classList.add('is-spinning');
      dom.turnStatusPill.textContent = '🎡 กำลังหมุนกรงสุ่มลูกบอล...';
      dom.btnRollNow.classList.add('hidden');
      dom.btnHostSkip.classList.add('hidden');
      dom.waitingRollerBanner.classList.remove('hidden');
      dom.waitingRollerBanner.textContent = 'ลุ้นเลย! กำลังสุ่มตัวถัดไป...';
      stopCountdownLoop();
      return;
    }

    if (room.turnState === 'waiting_roll' && roller) {
      dom.stageCage.classList.remove('is-spinning');
      dom.btnHostSkip.classList.remove('is-assist-ready');
      if (isMyTurn) {
        stopAssistWaitLoop();
        dom.turnStatusPill.textContent = '🔥 ตานี้ตาคุณ! เช็กกระดานเสร็จแล้วกดสุ่มได้เลย';
        dom.btnRollNow.classList.remove('hidden');
        dom.waitingRollerBanner.classList.add('hidden');
        dom.btnHostSkip.classList.add('hidden');
      } else {
        dom.turnStatusPill.innerHTML = `🎯 ตานี้ ${renderAvatarHtml(roller.avatar, roller.avatarImage, 'chip-avatar-photo')} ${escapeHtml(roller.name)} กดสุ่ม`;
        dom.btnRollNow.classList.add('hidden');
        dom.waitingRollerBanner.classList.remove('hidden');
        if (isHost) {
          stopAssistWaitLoop();
          dom.waitingRollerBanner.textContent = `กำลังรอ ${roller.name} กดสุ่ม... (กดติ๊กกระดานด้านล่างได้เลย)`;
          dom.btnHostSkip.classList.remove('hidden');
          dom.btnHostSkip.title = 'หัวหน้าห้องกดสุ่มแทน';
        } else if (room.settings.turnSeconds === 0) {
          startAssistWaitLoop(room.turnReadyAt || Date.now(), roller.name);
        } else {
          stopAssistWaitLoop();
          dom.waitingRollerBanner.textContent = `กำลังรอ ${roller.name} กดสุ่ม... (กดติ๊กกระดานด้านล่างได้เลย)`;
          dom.btnHostSkip.classList.add('hidden');
        }
      }
      startCountdownLoop(room.turnDeadlineAt, room.settings.turnSeconds, false);
    } else if (room.turnState === 'revealing') {
      stopAssistWaitLoop();
      dom.stageCage.classList.remove('is-spinning');
      dom.turnStatusPill.textContent = '✨ เช็กกระดานของตัวเองได้เลย!';
      dom.btnRollNow.classList.add('hidden');
      dom.btnHostSkip.classList.add('hidden');
      dom.waitingRollerBanner.classList.remove('hidden');
      dom.waitingRollerBanner.textContent = 'พักให้ทุกคนเช็กกระดานสักครู่ ก่อนสุ่มตาถัดไป...';
      startCountdownLoop(room.revealEndsAt, 8, true);
    } else {
      stopAssistWaitLoop();
      dom.btnRollNow.classList.add('hidden');
      dom.btnHostSkip.classList.add('hidden');
      dom.waitingRollerBanner.classList.remove('hidden');
      dom.waitingRollerBanner.textContent =
        room.remainingCount === 0 ? 'สุ่มครบ 75 ตัวแล้ว!' : 'กำลังสุ่มชื่อคนกด...';
      stopCountdownLoop();
    }
  }

  function startAssistWaitLoop(turnReadyAt, rollerName) {
    stopAssistWaitLoop();
    const readyAt = turnReadyAt || Date.now() + (state.serverClockOffsetMs || 0);

    function tick() {
      const syncedNow = Date.now() + (state.serverClockOffsetMs || 0);
      const elapsed = Math.max(0, syncedNow - readyAt);
      const remainMs = Math.max(0, ASSIST_WAIT_MS - elapsed);
      if (remainMs <= 0) {
        dom.waitingRollerBanner.textContent = `⏰ เกิน 30 วิแล้ว! เพื่อนคนไหนก็กดสุ่มแทน ${rollerName} ได้เลย`;
        dom.btnHostSkip.classList.remove('hidden');
        dom.btnHostSkip.classList.add('is-assist-ready');
        dom.btnHostSkip.title = 'กดสุ่มแทนเพื่อน';
        stopAssistWaitLoop(false);
        return;
      }
      const remainSec = Math.ceil(remainMs / 1000);
      dom.waitingRollerBanner.textContent = `กำลังรอ ${rollerName} กดสุ่ม... (อีก ${remainSec} วิ เพื่อนกดสุ่มแทนได้)`;
      dom.btnHostSkip.classList.add('hidden');
      dom.btnHostSkip.classList.remove('is-assist-ready');
    }

    tick();
    state.assistInterval = setInterval(tick, 250);
  }

  function stopAssistWaitLoop(resetStyle = true) {
    if (state.assistInterval) {
      clearInterval(state.assistInterval);
      state.assistInterval = null;
    }
    if (resetStyle && dom.btnHostSkip) {
      dom.btnHostSkip.classList.remove('is-assist-ready');
    }
  }

  function startCountdownLoop(deadlineAt, totalSeconds, isReviewPause = false) {
    stopCountdownLoop();
    dom.timerBarFill.classList.toggle('is-review', isReviewPause);
    if (!deadlineAt || !totalSeconds) {
      dom.turnCountdownText.classList.add('hidden');
      dom.timerBarFill.style.width = '100%';
      return;
    }
    dom.turnCountdownText.classList.remove('hidden');
    state.lastTickSecond = null;

    function tick() {
      const syncedNow = Date.now() + (state.serverClockOffsetMs || 0);
      const remainingMs = Math.max(0, deadlineAt - syncedNow);
      const remainingSec = Math.ceil(remainingMs / 1000);
      const pct = Math.max(0, Math.min(100, (remainingMs / (totalSeconds * 1000)) * 100));
      dom.turnCountdownText.textContent = isReviewPause
        ? `เช็กกระดาน ${remainingSec} วิ`
        : `${remainingSec} วิ`;
      dom.timerBarFill.style.width = `${pct}%`;

      if (!isReviewPause && remainingSec <= 5 && remainingSec > 0 && remainingSec !== state.lastTickSecond) {
        state.lastTickSecond = remainingSec;
        if (state.room?.currentRollerId === state.playerId) {
          window.BingoSound.playCountdownTick();
        }
      }
      if (remainingMs <= 0) {
        stopCountdownLoop();
      }
    }

    tick();
    state.countdownInterval = setInterval(tick, 140);
  }

  function stopCountdownLoop() {
    if (state.countdownInterval) {
      clearInterval(state.countdownInterval);
      state.countdownInterval = null;
    }
    dom.turnCountdownText.classList.add('hidden');
    dom.timerBarFill.classList.remove('is-review');
    dom.timerBarFill.style.width = '100%';
  }

  function getClientActiveWinCellSets() {
    const sets = [...WIN_LINES];
    const s = state.room?.settings;
    if (s) {
      for (const id of s.extraPatterns || []) {
        const preset = EXTRA_PATTERN_PRESETS.find((p) => p.id === id);
        if (preset) sets.push(preset.cells);
      }
      for (const cp of s.customPatterns || []) {
        if (Array.isArray(cp.cells) && cp.cells.length >= 3) sets.push(cp.cells);
      }
    }
    return sets;
  }

  function computeAlmostBingoCells() {
    const almostSet = new Set();
    for (const cells of getClientActiveWinCellSets()) {
      const unmarked = cells.filter((idx) => !state.localMarked.has(idx));
      if (unmarked.length === 1) {
        almostSet.add(unmarked[0]);
      }
    }
    return almostSet;
  }

  function renderPlayBoard() {
    const room = state.room;
    if (!room) return;
    if (room.settings.freeCenter) state.localMarked.add(12);

    const drawnIdSet = new Set(room.drawnIds || []);
    for (const idx of [...state.localMarked]) {
      if (room.settings.freeCenter && idx === 12) continue;
      if (!drawnIdSet.has(state.localBoard[idx])) {
        state.localMarked.delete(idx);
      }
    }

    const almostSet = computeAlmostBingoCells();
    const winLineSet = new Set(
      room.phase === 'finished' && room.winner?.playerId === state.playerId
        ? room.winner.winningLine || []
        : []
    );

    const SLAB_3D_HTML =
      '<span class="tile-3d-slab" aria-hidden="true"><span class="slab-back"></span><span class="slab-edge-r"></span><span class="slab-edge-l"></span></span>';
    const getNeighborGlowClass = (centerIdx, idx) => {
      if (centerIdx === null || centerIdx === undefined || centerIdx === idx) return '';
      const cr = Math.floor(centerIdx / 5);
      const cc = centerIdx % 5;
      const r = Math.floor(idx / 5);
      const c = idx % 5;
      if (r === cr - 1 && c === cc) return 'neighbor-glow-bottom';
      if (r === cr + 1 && c === cc) return 'neighbor-glow-top';
      if (r === cr && c === cc - 1) return 'neighbor-glow-right';
      if (r === cr && c === cc + 1) return 'neighbor-glow-left';
      return '';
    };

    const markedAnimIdx = state.justMarkedPlayIdx;
    const unmarkedAnimIdx = state.justUnmarkedPlayIdx;
    state.justMarkedPlayIdx = null;
    state.justUnmarkedPlayIdx = null;
    let markedTileEl = null;

    dom.playBoardGrid.innerHTML = '';
    for (let i = 0; i < 25; i++) {
      const cellId = state.localBoard[i];
      const isFree = room.settings.freeCenter && i === 12;
      const isMarked = state.localMarked.has(i) || isFree;
      const isDrawn = isFree || drawnIdSet.has(cellId);
      const col = i % 5;
      const item = getPoolItemById(cellId);
      const label = isFree ? 'FREE' : item ? item.label : cellId || '';

      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = `bingo-tile col-${col}`;
      const sizeCls = getWordSizeClass(label);
      if (sizeCls && !isFree) tile.classList.add(sizeCls);
      if (isFree) tile.classList.add('is-free');
      if (isMarked) tile.classList.add('is-marked');
      if (almostSet.has(i)) tile.classList.add('is-almost');
      if (winLineSet.has(i)) tile.classList.add('is-win-cell');
      if (markedAnimIdx === i && isMarked) {
        tile.classList.add('anim-3d-mark');
        markedTileEl = tile;
      }
      if (unmarkedAnimIdx === i && !isMarked) tile.classList.add('anim-3d-unmark');
      const nGlow = getNeighborGlowClass(markedAnimIdx, i);
      if (nGlow) tile.classList.add(nGlow);

      tile.innerHTML = `
        ${isFree ? '' : SLAB_3D_HTML}
        <span class="tile-label">${escapeHtml(label)}</span>
        ${
          isMarked
            ? `<span class="tile-token">${STAR_SVG}<span class="token-mini-text">${escapeHtml(label)}</span></span>`
            : ''
        }
      `;

      if (!isFree && room.phase === 'playing') {
        tile.addEventListener('click', () => {
          if (state.localMarked.has(i)) {
            state.localMarked.delete(i);
            state.justUnmarkedPlayIdx = i;
            window.BingoSound.playUnstamp();
            sendWS({ type: 'update_marks', markedIndices: [...state.localMarked] });
            renderPlayBoard();
            return;
          }

          if (!isDrawn) {
            window.BingoSound.playError();
            tile.classList.remove('is-shake');
            void tile.offsetWidth;
            tile.classList.add('is-shake');
            const warnMsg =
              room.settings.mode === 'math'
                ? 'เลขนี้ยังไม่ออกนะ! ลองคิดโจทย์ที่สุ่มออกไปแล้วดูอีกครั้ง'
                : `"${label}" ยังไม่ได้ถูกสุ่มออกนะ!`;
            showToast(warnMsg, 'warning', 2200);
            return;
          }

          state.localMarked.add(i);
          state.justMarkedPlayIdx = i;
          window.BingoSound.playStamp();
          sendWS({ type: 'update_marks', markedIndices: [...state.localMarked] });
          renderPlayBoard();
        });
      }

      dom.playBoardGrid.appendChild(tile);
    }

    if (markedTileEl && window.BingoFX3D) {
      const playFrameEl = dom.playBoardGrid.closest('.board-frame');
      requestAnimationFrame(() => window.BingoFX3D.playTileBurst(playFrameEl, markedTileEl, 'gold'));
    }
  }

  function closeAvatarMenus() {
    dom.myAvatarMenu.classList.add('hidden');
    dom.quickChatBar.classList.add('hidden');
  }

  function clearPlayerBubble(playerId) {
    const existing = state.playerBubbles.get(playerId);
    if (existing?.timerId) clearTimeout(existing.timerId);
    state.playerBubbles.delete(playerId);
  }

  function clearAllPlayerBubbles() {
    for (const entry of state.playerBubbles.values()) {
      if (entry?.timerId) clearTimeout(entry.timerId);
    }
    state.playerBubbles.clear();
    state.recentActivityOrder = [];
    closeAvatarMenus();
  }

  function setPlayerBubble(playerId, kind, data, durationMs) {
    clearPlayerBubble(playerId);

    // Move active friend right into position #2 (immediately after our own avatar)
    if (playerId !== state.playerId) {
      state.recentActivityOrder = [
        playerId,
        ...state.recentActivityOrder.filter((id) => id !== playerId),
      ];
    }

    const timerId = setTimeout(() => {
      state.playerBubbles.delete(playerId);
      renderPlayAvatars();
    }, durationMs);

    state.playerBubbles.set(playerId, { kind, data, timerId });
    renderPlayAvatars();

    // Gently bring position #1 (Me) and #2 (Latest Active Friend) into view
    if (dom.playAvatarsRow) {
      dom.playAvatarsRow.scrollTo({ left: 0, behavior: 'smooth' });
    }
  }

  function getOrderedPlayAvatars(players) {
    if (!Array.isArray(players)) return [];
    const me = players.find((p) => p.id === state.playerId);
    const others = players.filter((p) => p.id !== state.playerId);
    const byId = new Map(others.map((p) => [p.id, p]));
    const activeOrdered = [];
    const seen = new Set();

    for (const id of state.recentActivityOrder) {
      const p = byId.get(id);
      if (p && !seen.has(id)) {
        activeOrdered.push(p);
        seen.add(id);
      }
    }
    for (const p of others) {
      if (!seen.has(p.id)) {
        activeOrdered.push(p);
        seen.add(p.id);
      }
    }
    return me ? [me, ...activeOrdered] : activeOrdered;
  }

  function buildTeaseBubbleInnerHtml(tease) {
    const markedSet = new Set(tease.markedIndices || []);
    const hotCellSet = new Set(tease.hotLineCells || []);
    const waitingSet = new Set(tease.waitingCells || []);
    const isSuperHot = tease.minRemaining <= 1;

    let headText = `👀 จิ้ม ${tease.markedCount || markedSet.size} ช่อง`;
    if (tease.zeroAwayCount > 0) {
      headText = '🏆 ครบแถวแล้ว!';
    } else if (tease.oneAwayCount >= 2) {
      headText = `⚡ รอ ${tease.oneAwayCount} แนว!`;
    } else if (tease.oneAwayCount === 1) {
      headText = '🔥 รออีก 1 ช่อง!';
    } else if (tease.minRemaining === 2) {
      headText = '✨ เหลือ 2 ช่อง';
    }

    let cellsHtml = '';
    for (let i = 0; i < 25; i++) {
      const isFree = tease.freeCenter && i === 12;
      const isMarked = markedSet.has(i);
      const isWaiting = waitingSet.has(i);
      const isHotMarked = isMarked && hotCellSet.has(i);
      const cls = isWaiting
        ? 'tease-cell is-waiting'
        : isFree
          ? 'tease-cell is-free'
          : isHotMarked
            ? 'tease-cell is-hot-marked'
            : isMarked
              ? 'tease-cell is-marked'
              : 'tease-cell';
      const symbol = isFree ? '★' : isWaiting ? '?' : isMarked ? '✓' : '';
      cellsHtml += `<span class="${cls}">${symbol}</span>`;
    }

    const linesSvg = (tease.hotLines || [])
      .map((line) => {
        if (!Array.isArray(line) || line.length < 5) return '';
        const a = line[0];
        const b = line[4];
        const x1 = (a % 5) * 20 + 10;
        const y1 = Math.floor(a / 5) * 20 + 10;
        const x2 = (b % 5) * 20 + 10;
        const y2 = Math.floor(b / 5) * 20 + 10;
        const warmCls = isSuperHot ? '' : ' is-warm';
        return `<line class="tease-line-stroke${warmCls}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" />`;
      })
      .join('');

    return `
      <div class="tease-bubble-head">${headText}</div>
      <div class="tease-mini-wrap">
        <div class="tease-mini-grid">${cellsHtml}</div>
        ${linesSvg ? `<svg class="tease-line-svg" viewBox="0 0 100 100" aria-hidden="true">${linesSvg}</svg>` : ''}
      </div>
    `;
  }

  function renderPlayAvatars() {
    const room = state.room;
    if (!room) return;
    dom.playAvatarsRow.innerHTML = '';

    const ordered = getOrderedPlayAvatars(room.players);
    ordered.forEach((p, idx) => {
      const isMe = p.id === state.playerId;
      const isRoller = room.currentRollerId === p.id && room.phase === 'playing';
      const bubble = state.playerBubbles.get(p.id);
      const isActiveSecond = !isMe && idx === 1 && Boolean(bubble);

      const wrap = document.createElement('div');
      wrap.className = `live-avatar-item${isMe ? ' is-me' : ''}${isRoller ? ' is-roller' : ''}${isActiveSecond ? ' is-active-friend' : ''}`;
      if (isMe) {
        wrap.title = 'แตะเพื่อพิมพ์ข้อความหรือโชว์แผงยั่วเพื่อน';
      }

      wrap.innerHTML = `
        ${isRoller && !bubble ? '<span class="roller-crown">👑</span>' : ''}
        <div class="live-avatar-circle">${renderAvatarHtml(p.avatar, p.avatarImage, 'avatar-photo')}</div>
        ${isMe ? '<span class="my-avatar-tap-badge" aria-hidden="true">💬</span>' : ''}
        <span class="live-avatar-name">${escapeHtml(isMe ? 'คุณ' : p.name)}</span>
      `;

      if (bubble) {
        const bEl = document.createElement('div');
        const alignCls = idx === 0 ? ' align-left' : '';
        if (bubble.kind === 'chat') {
          bEl.className = `player-bubble is-chat-bubble${alignCls}`;
          bEl.textContent = bubble.data.text || '';
        } else {
          const hotCls = bubble.data.minRemaining <= 1 ? ' is-super-hot' : '';
          bEl.className = `player-bubble is-tease-bubble${hotCls}${alignCls}`;
          bEl.innerHTML = buildTeaseBubbleInnerHtml(bubble.data);
        }
        bEl.title = 'แตะเพื่อปิด';
        bEl.addEventListener('click', (e) => {
          e.stopPropagation();
          clearPlayerBubble(p.id);
          renderPlayAvatars();
        });
        wrap.appendChild(bEl);
      }

      if (isMe) {
        wrap.addEventListener('click', (e) => {
          e.stopPropagation();
          window.BingoSound.playPop();
          dom.quickChatBar.classList.add('hidden');
          dom.myAvatarMenu.classList.toggle('hidden');
        });
      }

      dom.playAvatarsRow.appendChild(wrap);
    });
  }

  function showWinnerModal(winner) {
    if (!winner) return;
    const isHost = state.room?.hostId === state.playerId;
    const card = dom.modalWinner.querySelector('.winner-card');
    card.classList.remove('is-check-failed', 'is-winner-3d');
    dom.winnerTrophy.textContent = '🏆';
    dom.winnerTitle.textContent = 'BINGO!!';
    dom.winnerSubtitle.innerHTML = `${renderAvatarHtml(winner.avatar, winner.avatarImage, 'winner-avatar-photo')} ${escapeHtml(winner.name)} บิงโกแล้ว!`;
    dom.winnerStats.classList.remove('is-failed-badge');
    const patLabel = winner.winningPatternName ? `รูปแบบ: ${winner.winningPatternName} • ` : '';
    dom.winnerStats.textContent = `✅ ${patLabel}ชนะในตาที่ ${winner.turnsPlayed}`;

    if (Array.isArray(winner.winningLabels) && winner.winningLabels.length > 0) {
      dom.winnerLineChips.innerHTML = winner.winningLabels
        .map(
          (lbl, cIdx) =>
            `<span class="win-chip" style="--chip-delay:${180 + cIdx * 75}ms">${lbl === 'FREE' ? '★ FREE' : escapeHtml(lbl)}</span>`
        )
        .join('');
      dom.winnerLineChips.classList.remove('hidden');
    } else {
      dom.winnerLineChips.classList.add('hidden');
    }

    const winLineArr = Array.isArray(winner.winningLine) ? winner.winningLine : [];
    const winOrderMap = new Map(winLineArr.map((cellIdx, ord) => [cellIdx, ord]));
    const markedSet = new Set(winner.markedIndices || []);
    dom.winnerMiniBoard.innerHTML = '';
    (winner.board || []).forEach((label, idx) => {
      const cell = document.createElement('div');
      const isWin = winOrderMap.has(idx);
      const cls = isWin ? ' is-win' : markedSet.has(idx) ? ' is-marked' : '';
      cell.className = `wmb-cell${cls}`;
      if (isWin) {
        cell.style.setProperty('--win-delay', `${260 + winOrderMap.get(idx) * 95}ms`);
      }
      cell.textContent = label === 'FREE' ? '★' : label;
      dom.winnerMiniBoard.appendChild(cell);
    });

    dom.btnNewRound.classList.toggle('hidden', !isHost);
    dom.winnerWaitHost.classList.toggle('hidden', isHost);
    dom.btnWinnerClose.textContent = 'ดูหน้ากระดาน';
    dom.modalWinner.classList.remove('hidden');

    // Trigger 3D entrance + fireworks + golden comet show on the winner card!
    void card.offsetWidth;
    card.classList.add('is-winner-3d');
    if (window.BingoFX3D) {
      requestAnimationFrame(() => window.BingoFX3D.playVictoryShow(card));
    }
  }

  function showBingoCheckFailedModal(attempt) {
    if (!attempt) return;
    const card = dom.modalWinner.querySelector('.winner-card');
    card.classList.remove('is-winner-3d');
    card.classList.add('is-check-failed');
    dom.winnerTrophy.textContent = '🔍';
    dom.winnerTitle.textContent = 'ตรวจกระดาน BINGO!';
    dom.winnerSubtitle.innerHTML = `${renderAvatarHtml(attempt.avatar, attempt.avatarImage, 'winner-avatar-photo')} ${escapeHtml(attempt.name)} กด BINGO!`;
    dom.winnerStats.classList.add('is-failed-badge');
    dom.winnerStats.textContent = `❌ ${attempt.message}`;
    dom.winnerLineChips.classList.add('hidden');

    const markedSet = new Set(attempt.markedIndices || []);
    dom.winnerMiniBoard.innerHTML = '';
    (attempt.board || []).forEach((label, idx) => {
      const cell = document.createElement('div');
      cell.className = `wmb-cell${markedSet.has(idx) ? ' is-marked' : ''}`;
      cell.textContent = label === 'FREE' ? '★' : label;
      dom.winnerMiniBoard.appendChild(cell);
    });

    dom.btnNewRound.classList.add('hidden');
    dom.winnerWaitHost.classList.add('hidden');
    dom.btnWinnerClose.textContent = 'ปิดหน้าต่าง (เล่นต่อ)';
    dom.modalWinner.classList.remove('hidden');
  }

  // =========================================================================
  // PROFILE PHOTO & AVATAR PICKER (CLIENT-SIDE 128x128 CROP & COMPRESS)
  // =========================================================================
  function openProfileModal() {
    renderProfileModal();
    dom.modalProfile.classList.remove('hidden');
  }

  function renderProfileModal() {
    dom.profilePreviewCircle.innerHTML = renderAvatarHtml(
      AVATARS[state.avatarIndex % AVATARS.length],
      state.avatarImage,
      'avatar-photo'
    );
    dom.btnRemovePhoto.classList.toggle('hidden', !state.avatarImage);

    dom.profileEmojiGrid.innerHTML = '';
    AVATARS.forEach((emoji, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `emoji-opt-btn${!state.avatarImage && state.avatarIndex === idx ? ' active' : ''}`;
      btn.textContent = emoji;
      btn.addEventListener('click', () => {
        window.BingoSound.playPop();
        state.avatarIndex = idx;
        state.avatarImage = null;
        localStorage.setItem('bingo3d_avatar_idx', String(idx));
        localStorage.removeItem('bingo3d_avatar_img');
        renderLobbyAvatar();
        renderProfileModal();
      });
      dom.profileEmojiGrid.appendChild(btn);
    });
  }

  function compressImageFileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('อ่านไฟล์รูปไม่สำเร็จ'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('ไฟล์รูปภาพไม่ถูกต้อง'));
        img.onload = () => {
          const size = 128;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          // Center square crop
          const minSide = Math.min(img.width, img.height);
          const sx = (img.width - minSide) / 2;
          const sy = (img.height - minSide) / 2;
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          let dataUrl = canvas.toDataURL('image/jpeg', 0.78);
          if (dataUrl.length > 42000) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.55);
          }
          resolve(dataUrl);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // =========================================================================
  // IN-ROOM HOST SETTINGS MODAL (CHANGE MODE WITHOUT LEAVING ROOM!)
  // =========================================================================
  function setSegActive(container, value) {
    container.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', String(b.dataset.value) === String(value));
    });
  }

  function openRoomSettingsModal() {
    if (!state.room) return;
    const s = state.room.settings;
    state.rsMode = s.mode;
    state.rsTurnMode = s.turnMode;
    state.rsTurnSeconds = s.turnSeconds;
    state.rsMathDiff = s.mathDifficulty;
    state.rsExtraPatterns = [...(s.extraPatterns || [])];
    state.rsCustomPatterns = (s.customPatterns || []).map((c) => ({ ...c, cells: [...c.cells] }));

    dom.rsFreeCenter.checked = Boolean(s.freeCenter);
    dom.rsMathAnswer.checked = Boolean(s.mathShowAnswerInHistory);
    dom.rsVocabHint.checked = Boolean(s.showEnglishHints);
    setSegActive(dom.rsTurnMode, s.turnMode);
    setSegActive(dom.rsTurnTimer, s.turnSeconds);
    setSegActive(dom.rsMathDiff, s.mathDifficulty);

    updatePatternSummaries();
    renderRoomSettingsModeGrid();
    dom.modalRoomSettings.classList.remove('hidden');
  }

  function renderRoomSettingsModeGrid() {
    const cards = [
      { id: 'numbers', icon: '🎱', title: 'ตัวเลข 1–75', accent: 'cyan', disabled: false },
      { id: 'math', icon: '🧮', title: 'คิดเลข + − × ÷', accent: 'gold', disabled: false },
    ];
    const tabs = state.categories?.sheetTabs || [
      { id: 'sheet:ภาษาไทย', tabName: 'ภาษาไทย', count: 110, ready: true },
      { id: 'sheet:English', tabName: 'English', count: 110, ready: true },
    ];
    tabs.forEach((tab, idx) => {
      const isThai = tab.tabName.includes('ไทย');
      const isEng = tab.tabName.toLowerCase().includes('eng');
      cards.push({
        id: tab.id,
        icon: isThai ? '📖' : isEng ? '🔤' : '✨',
        title: isThai ? 'คำศัพท์ไทย' : tab.tabName,
        accent: idx % 2 === 0 ? 'emerald' : 'purple',
        disabled: !tab.ready,
      });
    });

    dom.rsModeGrid.innerHTML = '';
    for (const c of cards) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mode-card${state.rsMode === c.id ? ' selected' : ''}`;
      btn.dataset.accent = c.accent;
      btn.disabled = c.disabled;
      btn.innerHTML = `
        <span class="mode-check">✓</span>
        <span class="mode-icon">${c.icon}</span>
        <span class="mode-title">${c.title}</span>
      `;
      btn.addEventListener('click', () => {
        window.BingoSound.playPop();
        state.rsMode = c.id;
        renderRoomSettingsModeGrid();
      });
      dom.rsModeGrid.appendChild(btn);
    }

    dom.rsMathExtra.classList.toggle('hidden', state.rsMode !== 'math');
    dom.rsVocabExtra.classList.toggle('hidden', !state.rsMode.startsWith('sheet:'));
  }

  function saveRoomSettings() {
    window.BingoSound.playPop();
    sendWS({
      type: 'update_settings',
      settings: {
        mode: state.rsMode,
        freeCenter: dom.rsFreeCenter.checked,
        turnMode: state.rsTurnMode,
        turnSeconds: state.rsTurnSeconds,
        mathDifficulty: state.rsMathDiff,
        mathShowAnswerInHistory: dom.rsMathAnswer.checked,
        showEnglishHints: dom.rsVocabHint.checked,
        extraPatterns: [...state.rsExtraPatterns],
        customPatterns: state.rsCustomPatterns.map((c) => ({ ...c, cells: [...c.cells] })),
      },
    });
    dom.modalRoomSettings.classList.add('hidden');
  }

  // =========================================================================
  // HOST CUSTOM WIN PATTERN BUILDER & FULL-SCREEN ROOM RULES GALLERY
  // =========================================================================
  function buildMiniPatternHtml(cells, isSpecial = false) {
    const cellSet = new Set(cells || []);
    let html = '<div class="mini-pattern-5x5" aria-hidden="true">';
    for (let i = 0; i < 25; i++) {
      const cls = cellSet.has(i) ? (isSpecial ? 'on is-special' : 'on') : '';
      html += `<i class="${cls}"></i>`;
    }
    html += '</div>';
    return html;
  }

  function formatPatternsSummary(extraIds, customList) {
    const total = (extraIds?.length || 0) + (customList?.length || 0);
    if (total === 0) return 'มาตรฐาน 3 แนว (กดเพิ่มรูปแบบพิเศษได้)';
    const names = [];
    for (const id of extraIds || []) {
      const p = EXTRA_PATTERN_PRESETS.find((x) => x.id === id);
      if (p) names.push(p.name);
    }
    for (const cp of customList || []) {
      names.push(`⭐ ${cp.name}`);
    }
    return `มาตรฐาน 3 แนว + เพิ่ม ${total} แบบ (${names.slice(0, 2).join(', ')}${names.length > 2 ? '…' : ''})`;
  }

  function updatePatternSummaries() {
    if (dom.lobbyPatternsSummary) {
      dom.lobbyPatternsSummary.textContent = formatPatternsSummary(
        state.extraPatterns,
        state.customPatterns
      );
    }
    if (dom.rsPatternsSummary) {
      dom.rsPatternsSummary.textContent = formatPatternsSummary(
        state.rsExtraPatterns,
        state.rsCustomPatterns
      );
    }
  }

  function openPatternBuilder(target) {
    state.pbTarget = target;
    const srcExtra = target === 'room' ? state.rsExtraPatterns : state.extraPatterns;
    const srcCustom = target === 'room' ? state.rsCustomPatterns : state.customPatterns;
    state.pbExtra = [...srcExtra];
    state.pbCustom = srcCustom.map((c) => ({ ...c, cells: [...c.cells] }));
    state.pbDrawCells = new Set();
    dom.inputPbName.value = '';
    renderPatternBuilder();
    dom.modalPatternBuilder.classList.remove('hidden');
  }

  function renderPatternBuilder() {
    // 1. Preset toggle cards
    dom.pbPresetsGrid.innerHTML = '';
    for (const preset of EXTRA_PATTERN_PRESETS) {
      const isSelected = state.pbExtra.includes(preset.id);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `pb-preset-card${isSelected ? ' is-selected' : ''}`;
      card.innerHTML = `
        <span class="pb-preset-check">✓</span>
        ${buildMiniPatternHtml(preset.cells, true)}
        <span class="pb-preset-name">${escapeHtml(preset.name)}</span>
      `;
      card.addEventListener('click', () => {
        window.BingoSound.playPop();
        if (state.pbExtra.includes(preset.id)) {
          state.pbExtra = state.pbExtra.filter((id) => id !== preset.id);
        } else {
          state.pbExtra.push(preset.id);
        }
        renderPatternBuilder();
      });
      dom.pbPresetsGrid.appendChild(card);
    }

    // 2. Interactive 5x5 custom draw board
    dom.pbDrawGrid.innerHTML = '';
    for (let i = 0; i < 25; i++) {
      const isOn = state.pbDrawCells.has(i);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `pb-draw-cell${isOn ? ' is-on' : ''}`;
      btn.textContent = i === 12 ? '★' : isOn ? '✓' : '';
      btn.addEventListener('click', () => {
        window.BingoSound.playPop();
        if (state.pbDrawCells.has(i)) state.pbDrawCells.delete(i);
        else state.pbDrawCells.add(i);
        renderPatternBuilder();
      });
      dom.pbDrawGrid.appendChild(btn);
    }
    dom.pbDrawCount.textContent = `เลือก ${state.pbDrawCells.size} ช่อง`;

    // 3. Added custom patterns list
    dom.pbCustomList.innerHTML = '';
    state.pbCustom.forEach((cp, idx) => {
      const row = document.createElement('div');
      row.className = 'pb-custom-chip';
      row.innerHTML = `
        <div class="pb-custom-chip-left">
          ${buildMiniPatternHtml(cp.cells, true)}
          <div>
            <strong>⭐ ${escapeHtml(cp.name)}</strong>
            <small>ต้องครบ ${cp.cells.length} ช่องตามรูป</small>
          </div>
        </div>
        <button type="button" class="vocab-act-btn del" title="ลบสูตรนี้">🗑️</button>
      `;
      row.querySelector('.del').addEventListener('click', () => {
        window.BingoSound.playUnstamp();
        state.pbCustom.splice(idx, 1);
        renderPatternBuilder();
      });
      dom.pbCustomList.appendChild(row);
    });
  }

  function addCustomPatternFromDraw() {
    const cells = [...state.pbDrawCells].sort((a, b) => a - b);
    if (cells.length < 3) {
      window.BingoSound.playError();
      showToast('กรุณาแตะเลือกช่องสีทองบนกระดานอย่างน้อย 3 ช่องก่อนนะ', 'warning');
      return;
    }
    if (state.pbCustom.length >= 6) {
      window.BingoSound.playError();
      showToast('เพิ่มสูตรวาดเองได้สูงสุด 6 แบบต่อห้องนะ', 'warning');
      return;
    }
    const name = dom.inputPbName.value.trim().slice(0, 24) || `สูตรพิเศษ ${state.pbCustom.length + 1}`;
    state.pbCustom.push({
      id: `custom_${Date.now().toString(36)}_${state.pbCustom.length}`,
      name,
      cells,
    });
    state.pbDrawCells.clear();
    dom.inputPbName.value = '';
    window.BingoSound.playStamp();
    renderPatternBuilder();
    showToast(`เพิ่มกติกา "⭐ ${name}" แล้ว!`, 'success', 2000);
  }

  function savePatternBuilder() {
    window.BingoSound.playPop();
    // If user drew a pattern on the 5x5 grid but forgot to click "+ เพิ่ม", add it automatically!
    if (state.pbDrawCells.size >= 3 && state.pbCustom.length < 6) {
      const cells = [...state.pbDrawCells].sort((a, b) => a - b);
      const name = dom.inputPbName.value.trim().slice(0, 24) || `สูตรพิเศษ ${state.pbCustom.length + 1}`;
      state.pbCustom.push({ id: `custom_${Date.now().toString(36)}`, name, cells });
      state.pbDrawCells.clear();
    }

    if (state.pbTarget === 'room') {
      state.rsExtraPatterns = [...state.pbExtra];
      state.rsCustomPatterns = state.pbCustom.map((c) => ({ ...c, cells: [...c.cells] }));
    } else {
      state.extraPatterns = [...state.pbExtra];
      state.customPatterns = state.pbCustom.map((c) => ({ ...c, cells: [...c.cells] }));
    }
    updatePatternSummaries();
    dom.modalPatternBuilder.classList.add('hidden');
    showToast('บันทึกกติกาตำแหน่งบิงโกเรียบร้อย!', 'success', 2200);
  }

  function showRoomRulesModal(room, isUpdate = false) {
    if (!room) return;
    const s = room.settings || {};
    const hostPlayer = (room.players || []).find((p) => p.isHost);
    dom.rulesRoomSubtitle.textContent = isUpdate
      ? `⭐ หัวหน้าห้องอัปเดตกติกาบิงโกใหม่! (ห้อง ${room.code})`
      : `ห้อง ${room.code} • สร้างโดย ${hostPlayer?.name || 'หัวหน้าห้อง'}`;

    const timerText =
      s.turnSeconds === 0 ? '⏱️ ไม่จำกัดเวลา (รอ 30 วิเพื่อนกดแทนได้)' : `⏱️ จับเวลา ${s.turnSeconds} วิ/ตา`;
    dom.rulesMetaChips.innerHTML = `
      <span class="rules-meta-chip">${escapeHtml(getModeLabel(s.mode))}</span>
      <span class="rules-meta-chip">${s.freeCenter ? '⭐ ช่องกลาง FREE เปิด' : '⬛ ช่องกลาง FREE ปิด (25 ช่อง)'}</span>
      <span class="rules-meta-chip">${timerText}</span>
    `;

    // Build visual 5x5 gallery: Always 3 Standard patterns + Host's Extra & Custom patterns!
    const galleryItems = [
      { title: 'แนวนอน (แถวใดก็ได้)', cells: [5, 6, 7, 8, 9], isSpecial: false },
      { title: 'แนวตั้ง (หลักใดก็ได้)', cells: [2, 7, 12, 17, 22], isSpecial: false },
      { title: 'แนวทแยง (ซ้าย/ขวา)', cells: [0, 6, 12, 18, 24], isSpecial: false },
    ];

    for (const id of s.extraPatterns || []) {
      const preset = EXTRA_PATTERN_PRESETS.find((p) => p.id === id);
      if (preset) {
        galleryItems.push({ title: preset.name, cells: preset.cells, isSpecial: true });
      }
    }
    for (const cp of s.customPatterns || []) {
      galleryItems.push({ title: `⭐ ${cp.name}`, cells: cp.cells, isSpecial: true });
    }

    dom.rulesPatternsGallery.innerHTML = '';
    for (const item of galleryItems) {
      const card = document.createElement('div');
      card.className = `rules-pattern-card${item.isSpecial ? ' is-special' : ''}`;
      card.innerHTML = `
        <span class="rp-badge">${item.isSpecial ? '⭐ กติกาพิเศษ' : 'มาตรฐาน'}</span>
        ${buildMiniPatternHtml(item.cells, item.isSpecial)}
        <span class="rp-title">${escapeHtml(item.title)}</span>
      `;
      dom.rulesPatternsGallery.appendChild(card);
    }

    const extraCount = (s.extraPatterns?.length || 0) + (s.customPatterns?.length || 0);
    const bullets = [
      extraCount > 0
        ? `ทำครบ <strong>3 แนวมาตรฐาน</strong> หรือ <strong>รูปแบบพิเศษสีส้ม (${extraCount} แบบ)</strong> รูปใดก็ได้ แล้วรีบกด <strong>BINGO!</strong>`
        : `เรียงครบ <strong>5 ช่อง</strong> แนวนอน แนวตั้ง หรือแนวทแยง แล้วรีบกดปุ่ม <strong>BINGO!</strong>`,
      s.freeCenter
        ? `ช่องตรงกลาง <strong>★ FREE</strong> นับให้ฟรีทันที (วางตัวเลข/คำเอง 24 ช่อง ห้ามซ้ำกัน)`
        : `ห้องนี้ปิดช่อง FREE ต้องวางตัวเลข/คำครบทั้ง <strong>25 ช่อง</strong> (ห้ามซ้ำกัน)`,
      `ช่องที่ยังไม่ได้ถูกสุ่มออกจะกดไม่ติด (กันจิ้มผิด) และเปิดดูภาพกติกาห้องนี้ย้อนหลังได้ที่ปุ่ม <strong>📜</strong> ด้านบนเสมอ`,
      s.turnSeconds === 0
        ? `โหมดไม่จับเวลา: รอเจ้าของคิวกดเองก่อน <strong>30 วินาที</strong> ถ้ายังไม่กด เพื่อนคนไหนในห้องก็กด <strong>⏭️ สุ่มแทน</strong> ได้เลย`
        : `จับเวลาคนละ <strong>${s.turnSeconds} วินาที</strong> ถ้าหมดเวลาระบบจะสุ่มให้ทันที`,
    ];
    dom.rulesBulletsList.innerHTML = bullets.map((b) => `<li>${b}</li>`).join('');

    dom.btnRulesConfirm.innerHTML =
      room.phase === 'setup'
        ? '<span>✅ เข้าใจกติกาแล้ว — เริ่มจัดกระดาน!</span>'
        : '<span>✅ เข้าใจกติกาแล้ว — กลับไปเล่นต่อ!</span>';
    if (state.activeTour) closeTour(false);
    dom.modalRoomRules.classList.remove('hidden');
  }

  // =========================================================================
  // WEB VOCABULARY MANAGER (VIEW / ADD / EDIT / DELETE THAI & ENGLISH)
  // =========================================================================
  async function openVocabModal(defaultTab = 'ภาษาไทย') {
    state.vocabTab = defaultTab;
    state.vocabSearch = '';
    state.editingWord = null;
    dom.inputVocabSearch.value = '';
    dom.inputNewWord.value = '';
    dom.inputNewHint.value = '';
    dom.modalVocab.classList.remove('hidden');
    await loadVocabTab(defaultTab);
  }

  async function loadVocabTab(tabName) {
    state.vocabTab = tabName;
    state.editingWord = null;
    dom.vtabThai.classList.toggle('active', tabName === 'ภาษาไทย');
    dom.vtabEnglish.classList.toggle('active', tabName === 'English');
    dom.inputNewWord.placeholder =
      tabName === 'English' ? 'พิมพ์คำศัพท์อังกฤษ เช่น Butterfly' : 'พิมพ์คำศัพท์ไทย เช่น แพนด้า';
    dom.inputNewHint.placeholder =
      tabName === 'English' ? 'คำแปลไทย (ไม่บังคับ) เช่น ผีเสื้อ' : 'หมวดย่อย (ไม่บังคับ) เช่น สัตว์';
    dom.vocabList.innerHTML = '<div class="history-empty">กำลังโหลดคลังคำศัพท์...</div>';

    try {
      const res = await fetch(`/api/vocab?tab=${encodeURIComponent(tabName)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'โหลดคำศัพท์ไม่สำเร็จ');
      applyVocabPayload(data);
    } catch (err) {
      showToast(err.message, 'error');
      dom.vocabList.innerHTML = `<div class="history-empty">⚠️ ${escapeHtml(err.message)}</div>`;
    }
  }

  function applyVocabPayload(data) {
    state.vocabItems = data.items || [];
    if (Array.isArray(data.tabs)) {
      const th = data.tabs.find((t) => t.tabName === 'ภาษาไทย');
      const en = data.tabs.find((t) => t.tabName === 'English');
      if (th) dom.vtabThaiCount.textContent = String(th.count);
      if (en) dom.vtabEngCount.textContent = String(en.count);
      if (state.categories) {
        state.categories.sheetTabs = data.tabs;
        renderModeGrid();
      }
    }
    dom.vocabTotalPill.textContent = `${state.vocabItems.length} คำ`;
    renderVocabList();
  }

  function renderVocabList() {
    const q = state.vocabSearch.trim().toLowerCase();
    const filtered = state.vocabItems.filter(
      (item) =>
        !q ||
        item.word.toLowerCase().includes(q) ||
        (item.hint || '').toLowerCase().includes(q)
    );

    if (filtered.length === 0) {
      dom.vocabList.innerHTML = '<div class="history-empty">ไม่พบคำศัพท์ที่ค้นหา</div>';
      return;
    }

    dom.vocabList.innerHTML = '';
    filtered.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'vocab-row';

      if (state.editingWord === item.word) {
        row.innerHTML = `
          <div class="vocab-edit-inputs">
            <input type="text" class="ve-word" maxlength="40" value="${escapeHtml(item.word)}" />
            <input type="text" class="ve-hint" maxlength="40" value="${escapeHtml(item.hint || '')}" placeholder="คำแปล/หมวด" />
          </div>
          <div class="vocab-row-actions">
            <button type="button" class="vocab-act-btn save">✓</button>
            <button type="button" class="vocab-act-btn cancel">✕</button>
          </div>
        `;
        const wordInput = row.querySelector('.ve-word');
        const hintInput = row.querySelector('.ve-hint');
        row.querySelector('.save').addEventListener('click', () =>
          saveEditedVocabWord(item.word, wordInput.value, hintInput.value)
        );
        row.querySelector('.cancel').addEventListener('click', () => {
          state.editingWord = null;
          renderVocabList();
        });
      } else {
        row.innerHTML = `
          <div class="vocab-row-main">
            <span class="vocab-idx">#${idx + 1}</span>
            <span class="vocab-word">${escapeHtml(item.word)}</span>
            ${item.hint ? `<span class="vocab-hint">(${escapeHtml(item.hint)})</span>` : ''}
          </div>
          <div class="vocab-row-actions">
            <button type="button" class="vocab-act-btn edit" title="แก้ไข">✏️</button>
            <button type="button" class="vocab-act-btn del" title="ลบ">🗑️</button>
          </div>
        `;
        row.querySelector('.edit').addEventListener('click', () => {
          window.BingoSound.playPop();
          state.editingWord = item.word;
          renderVocabList();
        });
        row.querySelector('.del').addEventListener('click', () => deleteVocabItem(item.word));
      }

      dom.vocabList.appendChild(row);
    });
  }

  async function addVocabItem(e) {
    e.preventDefault();
    const word = dom.inputNewWord.value.trim();
    const hint = dom.inputNewHint.value.trim();
    if (!word) return;

    dom.btnAddVocab.disabled = true;
    try {
      const res = await fetch('/api/vocab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tabName: state.vocabTab, word, hint }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'เพิ่มคำศัพท์ไม่สำเร็จ');
      window.BingoSound.playStamp();
      dom.inputNewWord.value = '';
      dom.inputNewHint.value = '';
      applyVocabPayload(data);
      showToast(`เพิ่มคำศัพท์ "${word}" เรียบร้อย!`, 'success', 2200);
    } catch (err) {
      window.BingoSound.playError();
      showToast(err.message, 'error');
    } finally {
      dom.btnAddVocab.disabled = false;
    }
  }

  async function saveEditedVocabWord(oldWord, newWord, newHint) {
    try {
      const res = await fetch('/api/vocab', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tabName: state.vocabTab,
          oldWord,
          word: newWord.trim(),
          hint: newHint.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'แก้ไขคำศัพท์ไม่สำเร็จ');
      window.BingoSound.playPop();
      state.editingWord = null;
      applyVocabPayload(data);
      showToast(`บันทึกการแก้ไข "${newWord.trim()}" แล้ว!`, 'success', 2000);
    } catch (err) {
      window.BingoSound.playError();
      showToast(err.message, 'error');
    }
  }

  async function deleteVocabItem(word) {
    if (!confirm(`ต้องการลบคำศัพท์ "${word}" ออกจากหมวด ${state.vocabTab} ไหม?`)) return;
    try {
      const res = await fetch('/api/vocab', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tabName: state.vocabTab, word }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'ลบคำศัพท์ไม่สำเร็จ');
      window.BingoSound.playUnstamp();
      applyVocabPayload(data);
      showToast(`ลบ "${word}" เรียบร้อย`, 'info', 2000);
    } catch (err) {
      window.BingoSound.playError();
      showToast(err.message, 'error');
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // =========================================================================
  // EVENT BINDINGS
  // =========================================================================
  function bindSegmentedControl(container, onChange) {
    container.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.BingoSound.playPop();
        container.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        onChange(btn.dataset.value);
      });
    });
  }

  function initEvents() {
    // Theme Modal
    dom.btnOpenTheme.addEventListener('click', () => {
      window.BingoSound.playPop();
      dom.inputCustomSheet.value = state.customSheetId;
      dom.modalTheme.classList.remove('hidden');
    });
    dom.btnCloseTheme.addEventListener('click', () => dom.modalTheme.classList.add('hidden'));
    dom.modalTheme.addEventListener('click', (e) => {
      if (e.target === dom.modalTheme) dom.modalTheme.classList.add('hidden');
    });
    dom.pickThemeNeon.addEventListener('click', () => {
      window.BingoSound.playPop();
      applyTheme('neon');
      showToast('สลับเป็นธีม Dark Neon Glass 3D แล้ว!', 'success', 2000);
    });
    dom.pickThemeToybox.addEventListener('click', () => {
      window.BingoSound.playPop();
      applyTheme('toybox');
      showToast('สลับเป็นธีม Toybox 3D สดใสแล้ว!', 'success', 2000);
    });
    dom.btnApplySheet.addEventListener('click', () => {
      state.customSheetId = dom.inputCustomSheet.value.trim();
      localStorage.setItem('bingo3d_custom_sheet', state.customSheetId);
      loadCategories(true);
      dom.modalTheme.classList.add('hidden');
    });

    // Sound Mute Toggle
    dom.btnSound.addEventListener('click', () => {
      window.BingoSound.setMuted(!window.BingoSound.muted);
      updateSoundUI();
      if (!window.BingoSound.muted) window.BingoSound.playPop();
    });

    // Leave Room
    dom.btnHome.addEventListener('click', () => {
      if (state.room && !confirm('ต้องการออกจากห้องนี้กลับไปหน้าหลักไหม?')) return;
      clearActiveSession();
      sendWS({ type: 'leave_room' });
      disconnectRoomWS();
      state.room = null;
      state.playerId = null;
      clearAllPlayerBubbles();
      stopCountdownLoop();
      stopAssistWaitLoop();
      stopRouletteAnimation();
      dom.modalRoomRules.classList.add('hidden');
      switchView('lobby');
    });

    dom.btnCopyTop.addEventListener('click', copyInviteLink);
    dom.btnCopyInvite.addEventListener('click', copyInviteLink);

    // Lobby Avatar & Profile Photo Picker
    dom.btnCycleAvatar.addEventListener('click', () => {
      window.BingoSound.playPop();
      openProfileModal();
    });
    dom.btnCloseProfile.addEventListener('click', () => dom.modalProfile.classList.add('hidden'));
    dom.modalProfile.addEventListener('click', (e) => {
      if (e.target === dom.modalProfile) dom.modalProfile.classList.add('hidden');
    });
    dom.btnUploadPhoto.addEventListener('click', () => {
      window.BingoSound.playPop();
      dom.inputProfileFile.value = '';
      dom.inputProfileFile.click();
    });
    dom.inputProfileFile.addEventListener('change', async () => {
      const file = dom.inputProfileFile.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await compressImageFileToDataUrl(file);
        state.avatarImage = dataUrl;
        try {
          localStorage.setItem('bingo3d_avatar_img', dataUrl);
        } catch {
          // Ignore localStorage quota error
        }
        window.BingoSound.playStamp();
        renderLobbyAvatar();
        renderProfileModal();
        showToast('ตั้งรูปโปรไฟล์เรียบร้อยแล้ว! 📷', 'success', 2200);
      } catch (err) {
        window.BingoSound.playError();
        showToast(err.message || 'ไม่สามารถอ่านรูปภาพได้', 'error');
      }
    });
    dom.btnRemovePhoto.addEventListener('click', () => {
      window.BingoSound.playPop();
      state.avatarImage = null;
      localStorage.removeItem('bingo3d_avatar_img');
      renderLobbyAvatar();
      renderProfileModal();
      showToast('กลับไปใช้อีโมจิโปรไฟล์แล้ว', 'info', 2000);
    });
    dom.inputNickname.addEventListener('input', () => {
      localStorage.setItem('bingo3d_nickname', dom.inputNickname.value);
    });

    // Lobby Tabs
    dom.tabCreate.addEventListener('click', () => {
      window.BingoSound.playPop();
      dom.tabCreate.classList.add('active');
      dom.tabJoin.classList.remove('active');
      dom.panelCreateBox.classList.remove('hidden');
      dom.panelJoinBox.classList.add('hidden');
    });
    dom.tabJoin.addEventListener('click', () => {
      window.BingoSound.playPop();
      dom.tabJoin.classList.add('active');
      dom.tabCreate.classList.remove('active');
      dom.panelJoinBox.classList.remove('hidden');
      dom.panelCreateBox.classList.add('hidden');
      dom.inputRoomCode.focus();
    });

    // Settings Segmented Controls
    bindSegmentedControl(dom.segTurnMode, (val) => {
      state.turnMode = val;
    });
    bindSegmentedControl(dom.segTurnTimer, (val) => {
      state.turnSeconds = Number(val);
    });
    bindSegmentedControl(dom.segMathDiff, (val) => {
      state.mathDifficulty = val;
    });

    // In-Room Host Settings Modal
    dom.btnOpenRoomSettings.addEventListener('click', () => {
      window.BingoSound.playPop();
      openRoomSettingsModal();
    });
    dom.btnCloseRs.addEventListener('click', () => dom.modalRoomSettings.classList.add('hidden'));
    dom.modalRoomSettings.addEventListener('click', (e) => {
      if (e.target === dom.modalRoomSettings) dom.modalRoomSettings.classList.add('hidden');
    });
    bindSegmentedControl(dom.rsTurnMode, (val) => {
      state.rsTurnMode = val;
    });
    bindSegmentedControl(dom.rsTurnTimer, (val) => {
      state.rsTurnSeconds = Number(val);
    });
    bindSegmentedControl(dom.rsMathDiff, (val) => {
      state.rsMathDiff = val;
    });
    dom.btnSaveRs.addEventListener('click', saveRoomSettings);

    // Host Custom Win Pattern Builder Modal
    dom.btnLobbyPatterns.addEventListener('click', () => {
      window.BingoSound.playPop();
      openPatternBuilder('lobby');
    });
    dom.btnRsPatterns.addEventListener('click', () => {
      window.BingoSound.playPop();
      openPatternBuilder('room');
    });
    dom.btnClosePb.addEventListener('click', () => dom.modalPatternBuilder.classList.add('hidden'));
    dom.modalPatternBuilder.addEventListener('click', (e) => {
      if (e.target === dom.modalPatternBuilder) dom.modalPatternBuilder.classList.add('hidden');
    });
    dom.btnPbClearDraw.addEventListener('click', () => {
      window.BingoSound.playPop();
      state.pbDrawCells.clear();
      renderPatternBuilder();
    });
    dom.btnPbAddCustom.addEventListener('click', addCustomPatternFromDraw);
    dom.btnPbDone.addEventListener('click', savePatternBuilder);

    // Full-Screen Room Rules Modal (openable anytime via 📜 button + auto-shown to guests on join)
    dom.btnRoomRules.addEventListener('click', () => {
      window.BingoSound.playPop();
      if (state.room) showRoomRulesModal(state.room, false);
    });
    dom.btnCloseRules.addEventListener('click', () => dom.modalRoomRules.classList.add('hidden'));
    dom.btnRulesConfirm.addEventListener('click', () => {
      window.BingoSound.playPop();
      dom.modalRoomRules.classList.add('hidden');
      maybeAutoStartTour(state.currentView);
    });
    dom.modalRoomRules.addEventListener('click', (e) => {
      if (e.target === dom.modalRoomRules) dom.modalRoomRules.classList.add('hidden');
    });

    dom.btnRefreshSheets.addEventListener('click', () => {
      window.BingoSound.playPop();
      loadCategories(true);
    });

    // Create Room
    dom.btnCreateRoom.addEventListener('click', async () => {
      window.BingoSound.playPop();
      const name = dom.inputNickname.value.trim() || 'น้องบิงโก';
      localStorage.setItem('bingo3d_nickname', name);
      dom.btnCreateRoom.disabled = true;
      try {
        const res = await fetch('/api/rooms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            avatar: AVATARS[state.avatarIndex],
            avatarImage: state.avatarImage || null,
            settings: {
              mode: state.selectedMode,
              freeCenter: dom.settingFreeCenter.checked,
              turnMode: state.turnMode,
              turnSeconds: state.turnSeconds,
              mathDifficulty: state.mathDifficulty,
              mathShowAnswerInHistory: dom.settingMathAnswer.checked,
              showEnglishHints: dom.settingVocabHint.checked,
              customSheetId: state.customSheetId || null,
              extraPatterns: [...state.extraPatterns],
              customPatterns: state.customPatterns.map((c) => ({ ...c, cells: [...c.cells] })),
            },
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'สร้างห้องไม่สำเร็จ');
        state.playerId = data.playerId;
        state.lastDrawnTurnSeen = 0;
        saveActiveSession(data.code, data.playerId);
        syncRoomState(data.room, true);
        connectRoomWS(data.code, data.playerId);
      } catch (err) {
        window.BingoSound.playError();
        showToast(err.message || 'สร้างห้องไม่สำเร็จ', 'error');
      } finally {
        dom.btnCreateRoom.disabled = false;
      }
    });

    // Join Room
    dom.btnJoinRoom.addEventListener('click', async () => {
      const code = dom.inputRoomCode.value.trim().toUpperCase();
      if (!code) {
        showToast('กรุณากรอกรหัสห้อง 4 ตัวอักษรก่อนนะ', 'warning');
        return;
      }
      window.BingoSound.playPop();
      const name = dom.inputNickname.value.trim() || 'เพื่อนบิงโก';
      localStorage.setItem('bingo3d_nickname', name);
      dom.btnJoinRoom.disabled = true;
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            avatar: AVATARS[state.avatarIndex],
            avatarImage: state.avatarImage || null,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'ไม่พบห้องรหัสนี้');
        state.playerId = data.playerId;
        state.lastDrawnTurnSeen = 0;
        saveActiveSession(data.code, data.playerId);
        syncRoomState(data.room, true);
        connectRoomWS(data.code, data.playerId);
        // Show full-screen room rules & visual winning patterns to joining guests!
        showRoomRulesModal(data.room, false);
      } catch (err) {
        window.BingoSound.playError();
        showToast(err.message || 'เข้าห้องไม่สำเร็จ', 'error');
      } finally {
        dom.btnJoinRoom.disabled = false;
      }
    });
    dom.inputRoomCode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') dom.btnJoinRoom.click();
    });

    // Setup Actions
    dom.btnAutofill.addEventListener('click', handleAutoFillBoard);
    dom.btnClearBoard.addEventListener('click', handleClearBoard);
    dom.inputPickerSearch.addEventListener('input', () => {
      state.pickerQuery = dom.inputPickerSearch.value;
      renderSetupView();
    });
    dom.btnToggleHideUsed.addEventListener('click', () => {
      window.BingoSound.playPop();
      state.hideUsedInPicker = !state.hideUsedInPicker;
      renderSetupView();
    });

    dom.btnReadyToggle.addEventListener('click', () => {
      window.BingoSound.playPop();
      const nextReady = !Boolean(state.room?.me?.ready);
      pushBoardUpdate(nextReady);
    });

    dom.btnHostStart.addEventListener('click', () => {
      window.BingoSound.playPop();
      sendWS({ type: 'start_game' });
    });

    // Play Actions
    dom.btnHistoryLeft.addEventListener('click', () => {
      dom.historyRail.scrollBy({ left: -210, behavior: 'smooth' });
    });
    dom.btnHistoryRight.addEventListener('click', () => {
      dom.historyRail.scrollBy({ left: 210, behavior: 'smooth' });
    });

    dom.btnRollNow.addEventListener('click', () => {
      dom.stageCage.classList.add('is-spinning');
      dom.btnRollNow.classList.add('hidden');
      window.BingoSound.playPop();
      sendWS({ type: 'roll_item', hostOverride: false });
    });

    dom.btnHostSkip.addEventListener('click', () => {
      window.BingoSound.playPop();
      sendWS({ type: 'roll_item', hostOverride: true });
    });

    dom.btnClaimBingo.addEventListener('click', () => {
      window.BingoSound.playPop();
      closeAvatarMenus();
      sendWS({ type: 'claim_bingo', markedIndices: [...state.localMarked] });
    });

    // Live Avatar Menu: Quick Chat & Mini Tease Board
    dom.btnActionChat.addEventListener('click', (e) => {
      e.stopPropagation();
      window.BingoSound.playPop();
      dom.myAvatarMenu.classList.add('hidden');
      dom.quickChatBar.classList.remove('hidden');
      dom.inputPlayChat.focus();
    });

    dom.btnActionTease.addEventListener('click', (e) => {
      e.stopPropagation();
      window.BingoSound.playPop();
      closeAvatarMenus();
      sendWS({ type: 'tease_board', markedIndices: [...state.localMarked] });
    });

    dom.quickChatPresets.querySelectorAll('.qc-chip').forEach((chip) => {
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        const text = (chip.dataset.text || chip.textContent || '').trim();
        if (!text) return;
        window.BingoSound.playPop();
        sendWS({ type: 'player_chat', text });
        dom.quickChatBar.classList.add('hidden');
      });
    });

    dom.quickChatBar.addEventListener('submit', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = dom.inputPlayChat.value.trim();
      if (!text) return;
      window.BingoSound.playPop();
      sendWS({ type: 'player_chat', text });
      dom.inputPlayChat.value = '';
      dom.quickChatBar.classList.add('hidden');
    });

    dom.btnCloseChat.addEventListener('click', (e) => {
      e.stopPropagation();
      dom.quickChatBar.classList.add('hidden');
    });

    dom.myAvatarMenu.addEventListener('click', (e) => e.stopPropagation());
    dom.quickChatBar.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => {
      if (!dom.myAvatarMenu.classList.contains('hidden')) {
        dom.myAvatarMenu.classList.add('hidden');
      }
    });

    // Winner Modal
    dom.btnNewRound.addEventListener('click', () => {
      window.BingoSound.playPop();
      sendWS({ type: 'new_round' });
    });
    dom.btnWinnerClose.addEventListener('click', () => {
      dom.modalWinner.classList.add('hidden');
    });

    // Web Vocabulary Manager Modal
    dom.btnOpenVocab.addEventListener('click', () => {
      window.BingoSound.playPop();
      const preferred = state.selectedMode === 'sheet:English' ? 'English' : 'ภาษาไทย';
      openVocabModal(preferred);
    });
    dom.btnCloseVocab.addEventListener('click', () => dom.modalVocab.classList.add('hidden'));
    dom.modalVocab.addEventListener('click', (e) => {
      if (e.target === dom.modalVocab) dom.modalVocab.classList.add('hidden');
    });
    dom.vtabThai.addEventListener('click', () => {
      window.BingoSound.playPop();
      loadVocabTab('ภาษาไทย');
    });
    dom.vtabEnglish.addEventListener('click', () => {
      window.BingoSound.playPop();
      loadVocabTab('English');
    });
    dom.formAddVocab.addEventListener('submit', addVocabItem);
    dom.inputVocabSearch.addEventListener('input', () => {
      state.vocabSearch = dom.inputVocabSearch.value;
      renderVocabList();
    });
    // Add to Home Screen (PWA)
    const btnInstallPwa = $('btn-install-pwa');
    const modalInstall = $('modal-install');
    const btnCloseInstall = $('btn-close-install');
    const btnInstallOk = $('btn-install-ok');
    const installStepsList = $('install-steps-list');
    let deferredInstallPrompt = null;

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (isStandalone && btnInstallPwa) {
      btnInstallPwa.classList.add('hidden');
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (btnInstallPwa) btnInstallPwa.classList.remove('hidden');
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      if (btnInstallPwa) btnInstallPwa.classList.add('hidden');
      showToast('ติดตั้งไอคอน BINGO 3D ลงหน้าจอโฮมเรียบร้อยแล้ว! 🎉', 'success');
    });

    if (btnInstallPwa) {
      btnInstallPwa.addEventListener('click', async () => {
        window.BingoSound.playPop();
        if (deferredInstallPrompt) {
          deferredInstallPrompt.prompt();
          const choice = await deferredInstallPrompt.userChoice.catch(() => null);
          if (choice && choice.outcome === 'accepted') {
            deferredInstallPrompt = null;
          }
          return;
        }
        // Tailor instructions for Android Chrome vs iPhone Safari
        const isAndroid = /android/i.test(navigator.userAgent);
        if (isAndroid && installStepsList) {
          installStepsList.innerHTML = `
            <li>แตะปุ่ม <strong>เมนู (⋮)</strong> มุมขวาบนของ Chrome</li>
            <li>แตะ <strong>"เพิ่มลงในหน้าจอหลัก"</strong> หรือ <strong>"ติดตั้งแอป"</strong></li>
            <li>กด <strong>"เพิ่ม / ติดตั้ง"</strong> — ไอคอน <strong>BINGO 3D</strong> จะขึ้นหน้าจอโฮมทันที!</li>
          `;
        }
        if (modalInstall) modalInstall.classList.remove('hidden');
      });
    }
    if (btnCloseInstall) btnCloseInstall.addEventListener('click', () => modalInstall.classList.add('hidden'));
    if (btnInstallOk) btnInstallOk.addEventListener('click', () => modalInstall.classList.add('hidden'));
    if (modalInstall) {
      modalInstall.addEventListener('click', (e) => {
        if (e.target === modalInstall) modalInstall.classList.add('hidden');
      });
    }

    // Persistent How-to-Play Guide Modal (Type 1)
    dom.btnOpenHelp.addEventListener('click', () => {
      window.BingoSound.playPop();
      if (state.activeTour) closeTour(false);
      dom.modalHelp.classList.remove('hidden');
    });
    dom.btnCloseHelp.addEventListener('click', () => dom.modalHelp.classList.add('hidden'));
    dom.btnHelpOk.addEventListener('click', () => {
      window.BingoSound.playPop();
      dom.modalHelp.classList.add('hidden');
    });
    dom.modalHelp.addEventListener('click', (e) => {
      if (e.target === dom.modalHelp) dom.modalHelp.classList.add('hidden');
    });
    dom.btnReplayTour.addEventListener('click', () => {
      window.BingoSound.playPop();
      dom.modalHelp.classList.add('hidden');
      startTour(state.currentView || 'lobby', true);
    });

    // Spotlight Coach-Mark Tour Controls (Type 2)
    dom.btnTourNext.addEventListener('click', (e) => {
      e.stopPropagation();
      window.BingoSound.playPop();
      advanceTourStep();
    });
    dom.btnTourSkip.addEventListener('click', (e) => {
      e.stopPropagation();
      window.BingoSound.playPop();
      closeTour(true);
    });
    dom.tourLayer.addEventListener('click', (e) => {
      if (e.target === dom.tourLayer) closeTour(true);
    });
    window.addEventListener('resize', () => {
      if (state.activeTour) positionCurrentTourStep(false);
    });
    window.addEventListener(
      'scroll',
      () => {
        if (state.activeTour) positionCurrentTourStep(false);
      },
      { passive: true }
    );
  }

  // =========================================================================
  // INTERACTIVE SPOTLIGHT COACH-MARK TOUR (FIRST-TIME PER SCREEN, ESSENTIAL ONLY)
  // =========================================================================
  function getTourStorageKey(viewName) {
    return `bingo3d_tour_${viewName}_v1`;
  }

  function isElementVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function getTourStepsForView(viewName) {
    if (viewName === 'lobby') {
      const isJoinTab = !dom.panelJoinBox.classList.contains('hidden');
      const steps = [
        {
          selector: '#lobby-profile-row',
          title: '👤 ใส่ชื่อ & รูปโปรไฟล์',
          desc: 'แตะวงกลมเพื่อใส่รูปโปรไฟล์ตัวเอง (หรือเลือกอีโมจิ) แล้วพิมพ์ชื่อเล่นของคุณตรงนี้',
        },
        {
          selector: '#lobby-tab-switch',
          title: '🏠 สร้างห้อง / เข้าห้องเพื่อน',
          desc: 'เลือก "สร้างห้อง" เพื่อเปิดห้องชวนเพื่อน หรือ "เข้าห้องเพื่อน" เพื่อกรอกรหัส 4 ตัว',
        },
      ];
      if (!isJoinTab) {
        steps.push({
          selector: '#mode-grid',
          title: '🎱 เลือกโหมดที่อยากเล่น',
          desc: 'ค่าเริ่มต้นคือ ตัวเลข 1–75 แบบคลาสสิก หรือแตะสลับเป็นคิดเลข / คำศัพท์ไทย-อังกฤษได้',
        });
        steps.push({
          selector: '#btn-create-room',
          title: '🚀 กดสร้างห้องได้เลย!',
          desc: 'กดปุ่มนี้เพื่อเปิดห้อง แล้วนำรหัสห้อง 4 ตัวไปแชร์ให้เพื่อนเข้ามาเล่นด้วยกัน',
        });
      } else {
        steps.push({
          selector: '#btn-join-room',
          title: '🚪 กดเข้าห้องเพื่อนได้เลย!',
          desc: 'ตรวจดูรหัสห้อง 4 ตัว แล้วกดปุ่มนี้เพื่อเข้าไปจัดกระดานพร้อมเพื่อนทันที',
        });
      }
      return steps;
    }

    if (viewName === 'setup') {
      return [
        {
          selector: '#top-room-pill',
          title: '📋 รหัสห้องชวนเพื่อน',
          desc: 'แตะตรงนี้เพื่อคัดลอกรหัสหรือส่งลิงก์ให้เพื่อนกดเข้าห้องมาเล่นด้วยกัน',
        },
        {
          selector: '#btn-autofill',
          title: '⚡ สุ่มลงทุกช่องในคลิกเดียว',
          desc: 'แตะเลือกเลข/คำลงตาราง 5×5 เอง (ห้ามซ้ำกัน) หรือกดปุ่มนี้ให้สุ่มเติมเต็มกระดานทันที',
        },
        {
          selector: '#btn-ready-toggle',
          title: '✅ กด "พร้อมแล้ว!"',
          desc: 'วางครบทุกช่องแล้วกดปุ่มนี้ เพื่อให้หัวหน้าห้องกดเริ่มเกมได้เลย',
        },
      ];
    }

    if (viewName === 'play') {
      return [
        {
          selector: '#caller-stage',
          title: '🎯 แท่นสุ่มเลข / คำศัพท์',
          desc: 'ดูเลขหรือคำที่สุ่มออกตรงนี้ พอถึงคิวคุณแท่นจะเรืองแสงสีทองพร้อมปุ่มให้กดสุ่ม!',
        },
        {
          selector: '#play-board-grid',
          title: '⭐ จิ้มช่องที่ออก & กด BINGO!',
          desc: 'แตะจิ้มช่องที่สุ่มออกแล้วให้ติดดาว เรียงครบ 5 ช่อง (แนวนอน/ตั้ง/ทแยง) รีบกดปุ่ม BINGO! ด้านล่าง',
        },
        {
          selector: '#play-avatars-row .live-avatar-item.is-me',
          title: '💬 แตะรูปตัวเองเพื่อแชต / ยั่วเพื่อน',
          desc: 'แตะรูปโปรไฟล์ตัวเองเพื่อส่งข้อความเด้งบนหัว หรือโชว์แผงจิ๋วยั่วเพื่อนได้ด้วย!',
        },
      ];
    }

    return [];
  }

  function maybeAutoStartTour(viewName) {
    try {
      if (localStorage.getItem(getTourStorageKey(viewName)) === '1') return;
    } catch {
      return;
    }
    setTimeout(() => {
      if (state.currentView !== viewName) return;
      if (state.activeTour) return;
      if (!dom.modalHelp.classList.contains('hidden')) return;
      if (!dom.modalRoomRules.classList.contains('hidden')) return;
      if (!dom.modalPatternBuilder.classList.contains('hidden')) return;
      startTour(viewName, false);
    }, 520);
  }

  function startTour(viewName, isManualReplay = false) {
    const rawSteps = getTourStepsForView(viewName);
    const validSteps = rawSteps.filter((s) => isElementVisible(document.querySelector(s.selector)));
    if (validSteps.length === 0) {
      if (isManualReplay) showToast('หน้านี้ไม่มีจุดแนะนำเพิ่มเติมแล้ว', 'info', 2000);
      return;
    }
    state.activeTour = { viewName, steps: validSteps, index: 0 };
    dom.tourLayer.classList.remove('hidden');
    positionCurrentTourStep(true);
  }

  function positionCurrentTourStep(shouldScroll = true) {
    const tour = state.activeTour;
    if (!tour) return;
    const step = tour.steps[tour.index];
    const target = step ? document.querySelector(step.selector) : null;
    if (!target || !isElementVisible(target)) {
      advanceTourStep();
      return;
    }

    dom.tourStepBadge.textContent = `${tour.index + 1} / ${tour.steps.length}`;
    dom.tourTitle.textContent = step.title;
    dom.tourDesc.textContent = step.desc;
    dom.btnTourNext.textContent = tour.index === tour.steps.length - 1 ? 'เข้าใจแล้ว! ✓' : 'ถัดไป →';

    const applyCoords = () => {
      if (!state.activeTour || state.activeTour.index !== tour.index) return;
      const rect = target.getBoundingClientRect();
      const pad = 6;
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      const hlLeft = Math.max(4, rect.left - pad);
      const hlTop = Math.max(4, rect.top - pad);
      const hlWidth = Math.min(vw - hlLeft - 4, rect.width + pad * 2);
      const hlHeight = Math.min(vh - hlTop - 4, rect.height + pad * 2);

      dom.tourHighlight.style.left = `${hlLeft}px`;
      dom.tourHighlight.style.top = `${hlTop}px`;
      dom.tourHighlight.style.width = `${hlWidth}px`;
      dom.tourHighlight.style.height = `${hlHeight}px`;

      // Measure tooltip box and place below or above target cleanly
      const tipW = dom.tourTooltip.offsetWidth || 280;
      const tipH = dom.tourTooltip.offsetHeight || 132;
      const spaceBelow = vh - (rect.bottom + pad);
      const spaceAbove = rect.top - pad;

      let tipTop;
      let arrowPos = 'top';
      if (spaceBelow >= tipH + 16) {
        tipTop = rect.bottom + pad + 12;
        arrowPos = 'top';
      } else if (spaceAbove >= tipH + 16) {
        tipTop = rect.top - pad - tipH - 12;
        arrowPos = 'bottom';
      } else {
        tipTop = Math.max(12, Math.min(vh - tipH - 12, vh / 2 - tipH / 2));
        arrowPos = 'none';
      }

      const targetCenterX = rect.left + rect.width / 2;
      const tipLeft = Math.max(12, Math.min(vw - tipW - 12, targetCenterX - tipW / 2));

      dom.tourTooltip.style.left = `${tipLeft}px`;
      dom.tourTooltip.style.top = `${tipTop}px`;

      dom.tourArrow.classList.remove('is-top', 'is-bottom', 'hidden');
      if (arrowPos === 'none') {
        dom.tourArrow.classList.add('hidden');
      } else {
        dom.tourArrow.classList.add(arrowPos === 'top' ? 'is-top' : 'is-bottom');
        const arrowLeft = Math.max(18, Math.min(tipW - 30, targetCenterX - tipLeft - 6));
        dom.tourArrow.style.left = `${arrowLeft}px`;
      }
    };

    if (shouldScroll) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      applyCoords();
      setTimeout(applyCoords, 260);
    } else {
      applyCoords();
    }
  }

  function advanceTourStep() {
    const tour = state.activeTour;
    if (!tour) return;
    if (tour.index + 1 >= tour.steps.length) {
      closeTour(true);
      return;
    }
    tour.index += 1;
    positionCurrentTourStep(true);
  }

  function closeTour(markSeen = true) {
    const tour = state.activeTour;
    if (tour && markSeen) {
      try {
        localStorage.setItem(getTourStorageKey(tour.viewName), '1');
      } catch {
        // Ignore storage error
      }
    }
    state.activeTour = null;
    dom.tourLayer.classList.add('hidden');
  }

  // =========================================================================
  // AUTO-REJOIN SESSION PERSISTENCE (RECOVER BOARD & MARKS AFTER REFRESH)
  // =========================================================================
  const SESSION_STORAGE_KEY = 'bingo3d_active_session';
  const SESSION_MAX_AGE_MS = 6 * 60 * 60 * 1000; // 6 hours

  function saveActiveSession(code, playerId) {
    if (!code || !playerId) return;
    try {
      localStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify({ code: String(code).toUpperCase(), playerId, savedAt: Date.now() })
      );
    } catch {
      // Ignore storage quota error
    }
  }

  function clearActiveSession() {
    try {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
  }

  function loadActiveSession() {
    try {
      const raw = localStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed?.code || !parsed?.playerId) return null;
      if (parsed.savedAt && Date.now() - parsed.savedAt > SESSION_MAX_AGE_MS) {
        clearActiveSession();
        return null;
      }
      return parsed;
    } catch {
      clearActiveSession();
      return null;
    }
  }

  async function tryResumeSavedSession(inviteCode) {
    const saved = loadActiveSession();
    if (!saved) return false;

    // If opened via an invite link to a DIFFERENT room, respect the new invite link
    if (inviteCode && inviteCode.toUpperCase() !== saved.code) {
      return false;
    }

    try {
      const res = await fetch(
        `/api/rooms/${encodeURIComponent(saved.code)}/resume?playerId=${encodeURIComponent(saved.playerId)}`
      );
      if (!res.ok) {
        clearActiveSession();
        return false;
      }
      const data = await res.json();
      if (!data?.room || !data?.playerId) {
        clearActiveSession();
        return false;
      }

      state.playerId = data.playerId;
      state.lastDrawnTurnSeen = data.room.history?.length || 0;
      saveActiveSession(data.code, data.playerId);
      syncRoomState(data.room, true);
      connectRoomWS(data.code, data.playerId);
      showToast(`🔄 กลับเข้าห้อง ${data.code} พร้อมแผงเดิมเรียบร้อย!`, 'success', 3200);
      return true;
    } catch {
      return false;
    }
  }

  // Reconnect WebSocket immediately when returning from another mobile app
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !state.intentionalClose && state.room && state.playerId) {
      if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
        connectRoomWS(state.room.code, state.playerId);
      }
    }
  });

  // =========================================================================
  // BOOTSTRAP
  // =========================================================================
  async function init() {
    applyTheme(state.theme);
    updateSoundUI();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    renderLobbyAvatar();
    dom.inputNickname.value = localStorage.getItem('bingo3d_nickname') || '';

    // Check ?room=XXXX invite link
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room');
    if (inviteCode) {
      dom.inputRoomCode.value = inviteCode.toUpperCase();
      dom.tabJoin.classList.add('active');
      dom.tabCreate.classList.remove('active');
      dom.panelJoinBox.classList.remove('hidden');
      dom.panelCreateBox.classList.add('hidden');
    }

    initEvents();
    const catsPromise = loadCategories(false);
    const resumed = await tryResumeSavedSession(inviteCode);
    if (!resumed) {
      catsPromise.finally(() => {
        if (state.currentView === 'lobby') maybeAutoStartTour('lobby');
      });
    }
  }

  init();
})();
