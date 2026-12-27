/**
 * BINGO 3D Online — HTTP + WebSocket Server (Node.js local / VPS runtime)
 * Uses the exact same REST + per-room WebSocket protocol as the Cloudflare Worker.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const {
  getCategories,
  getVocabTab,
  addVocabWord,
  updateVocabWord,
  deleteVocabWord,
} = require('./sheets');
const { BingoGameManager, AVATARS } = require('./gameEngine');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const gameManager = new BingoGameManager();

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(resolved, (err, stats) => {
    if (err || !stats.isFile()) {
      const indexPath = path.join(PUBLIC_DIR, 'index.html');
      fs.readFile(indexPath, (readErr, data) => {
        if (readErr) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(data);
      });
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    fs.createReadStream(resolved).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  if (pathname === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, rooms: gameManager.rooms.size, runtime: 'node' });
  }

  if (pathname === '/api/categories') {
    try {
      const refresh = urlObj.searchParams.get('refresh') === '1';
      const sheetId = urlObj.searchParams.get('sheetId') || null;
      const categories = await getCategories(refresh, sheetId);
      return sendJson(res, 200, { ...categories, avatars: AVATARS });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  if (pathname === '/api/vocab') {
    try {
      if (req.method === 'GET') {
        const tab = urlObj.searchParams.get('tab') || 'ภาษาไทย';
        return sendJson(res, 200, await getVocabTab(tab));
      }
      const body = await readJsonBody(req);
      if (req.method === 'POST') return sendJson(res, 201, await addVocabWord(body));
      if (req.method === 'PUT') return sendJson(res, 200, await updateVocabWord(body));
      if (req.method === 'DELETE') return sendJson(res, 200, await deleteVocabWord(body));
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/rooms' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const result = await gameManager.createRoomHttp(body);
      return sendJson(res, 201, result);
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  const joinMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{3,8})\/join$/);
  if (joinMatch && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const result = gameManager.joinRoomHttp(joinMatch[1].toUpperCase(), body);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 404, { error: err.message });
    }
  }

  const resumeMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{3,8})\/resume$/);
  if (resumeMatch && req.method === 'GET') {
    try {
      const playerId = urlObj.searchParams.get('playerId') || '';
      const result = gameManager.resumeRoomHttp(resumeMatch[1].toUpperCase(), playerId);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 404, { error: err.message });
    }
  }

  serveStatic(req, res, pathname);
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  // Attach socket to room/player if connected via /ws/:code?playerId=...
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const wsMatch = urlObj.pathname.match(/^\/ws\/([A-Za-z0-9]{3,8})$/);
  if (wsMatch) {
    const code = wsMatch[1].toUpperCase();
    const playerId = urlObj.searchParams.get('playerId');
    try {
      gameManager.attachSocket(ws, code, playerId);
    } catch (err) {
      ws.send(JSON.stringify({ type: 'error', message: err.message }));
      ws.close();
      return;
    }
  }

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    try {
      switch (msg.type) {
        case 'create_room':
          await gameManager.createRoom(ws, msg);
          break;
        case 'join_room':
          gameManager.joinRoom(ws, msg);
          break;
        case 'update_board':
          gameManager.updateBoard(ws, msg);
          break;
        case 'update_settings':
          await gameManager.updateRoomSettings(ws, msg.settings || {});
          break;
        case 'start_game':
          gameManager.startGame(ws);
          break;
        case 'roll_item':
          gameManager.rollNextItem(ws, { hostOverride: Boolean(msg.hostOverride) });
          break;
        case 'update_marks':
          gameManager.updateMarks(ws, msg);
          break;
        case 'player_chat':
          gameManager.sendPlayerChat(ws, msg);
          break;
        case 'tease_board':
          gameManager.teaseBoard(ws, msg);
          break;
        case 'claim_bingo':
          gameManager.claimBingo(ws, msg);
          break;
        case 'new_round':
          await gameManager.startNewRound(ws);
          break;
        case 'leave_room':
          gameManager.handleDisconnect(ws);
          ws._roomCode = null;
          ws._playerId = null;
          break;
        default:
          break;
      }
    } catch (err) {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'error', message: err.message || 'เกิดข้อผิดพลาด' }));
      }
    }
  });

  ws.on('close', () => {
    gameManager.handleDisconnect(ws);
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);

wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, '0.0.0.0', () => {
  console.log(`BINGO 3D Online server listening on http://localhost:${PORT}`);
});
