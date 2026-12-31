/**
 * BINGO 3D Online — Cloudflare Worker Entrypoint
 * Serves static UI assets (edge-cached from GitHub), Google Sheets vocabulary API,
 * room create/join REST endpoints, and per-room WebSockets routed to BingoRoomDO.
 */

import { getCategories } from './sheets.js';
import { BingoRoomDO, AVATARS } from './roomDO.js';

export { BingoRoomDO };

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const GITHUB_RAW_BASE =
  'https://raw.githubusercontent.com/bossrachun9696-stack/bingo-3d-online/main/public';

const STATIC_ROUTES = {
  '/': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/styles.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/app.js': { file: 'app.js', contentType: 'application/javascript; charset=utf-8' },
  '/sound.js': { file: 'sound.js', contentType: 'application/javascript; charset=utf-8' },
  '/fx3d.js': { file: 'fx3d.js', contentType: 'application/javascript; charset=utf-8' },
  '/manifest.json': { file: 'manifest.json', contentType: 'application/manifest+json; charset=utf-8' },
  '/sw.js': { file: 'sw.js', contentType: 'application/javascript; charset=utf-8' },
  '/icon-180.png': { file: 'icon-180.png', contentType: 'image/png' },
  '/icon-192.png': { file: 'icon-192.png', contentType: 'image/png' },
  '/icon-512.png': { file: 'icon-512.png', contentType: 'image/png' },
};

function generateRoomCode() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CODE_CHARS[bytes[i] % ROOM_CODE_CHARS.length];
  }
  return code;
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function serveEdgeAsset(pathname, search = '') {
  const route = STATIC_ROUTES[pathname] || STATIC_ROUTES['/index.html'];
  const upstreamUrl = `${GITHUB_RAW_BASE}/${route.file}${search}`;
  const upstream = await fetch(upstreamUrl, {
    cf: { cacheEverything: true, cacheTtl: route.file === 'index.html' ? 15 : 120 },
  });
  if (!upstream.ok) {
    return new Response(`Asset unavailable (${upstream.status})`, { status: 502 });
  }
  return new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': route.contentType,
      'Cache-Control': route.file === 'index.html' ? 'no-cache' : 'public, max-age=120',
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === '/favicon.ico') {
      return new Response(null, { status: 204 });
    }

    if (pathname === '/api/health') {
      return jsonResponse({ ok: true, runtime: 'cloudflare-workers' });
    }

    if (pathname === '/api/categories') {
      try {
        const sheetId = url.searchParams.get('sheetId') || null;
        if (!sheetId) {
          const vocabStub = env.BINGO_ROOM.getByName('__VOCAB_STORE__');
          const sheetTabs = await vocabStub.getVocabTabsMeta();
          return jsonResponse({
            spreadsheetId: '1Xg0o5PWx3IZIxCbXvIn-anwFNNkIyM0Q1EsG6KVfqsU',
            sheetUrl: 'https://docs.google.com/spreadsheets/d/1Xg0o5PWx3IZIxCbXvIn-anwFNNkIyM0Q1EsG6KVfqsU/edit',
            source: 'web-vocab',
            fetchedAt: Date.now(),
            sheetTabs,
            avatars: AVATARS,
          });
        }
        const categories = await getCategories(sheetId);
        return jsonResponse({ ...categories, avatars: AVATARS });
      } catch (err) {
        return jsonResponse({ error: err.message || 'โหลดคำศัพท์ไม่สำเร็จ' }, 500);
      }
    }

    // Persistent Web Vocabulary CRUD API (Thai & English directly from the web app!)
    if (pathname === '/api/vocab') {
      try {
        const vocabStub = env.BINGO_ROOM.getByName('__VOCAB_STORE__');
        if (request.method === 'GET') {
          const tab = url.searchParams.get('tab') || 'ภาษาไทย';
          return jsonResponse(await vocabStub.getVocabTab(tab));
        }
        if (request.method === 'POST') {
          const body = await request.json();
          return jsonResponse(await vocabStub.addVocabWord(body || {}), 201);
        }
        if (request.method === 'PUT') {
          const body = await request.json();
          return jsonResponse(await vocabStub.updateVocabWord(body || {}), 200);
        }
        if (request.method === 'DELETE') {
          const body = await request.json();
          return jsonResponse(await vocabStub.deleteVocabWord(body || {}), 200);
        }
      } catch (err) {
        return jsonResponse({ error: err.message || 'จัดการคำศัพท์ไม่สำเร็จ' }, 400);
      }
    }

    // Create a new room inside its own SQLite Durable Object
    if (pathname === '/api/rooms' && request.method === 'POST') {
      try {
        const body = await request.json();
        const code = generateRoomCode();
        const stub = env.BINGO_ROOM.getByName(code);
        const result = await stub.initRoom(code, body || {});
        return jsonResponse(result, 201);
      } catch (err) {
        return jsonResponse({ error: err.message || 'สร้างห้องไม่สำเร็จ' }, 400);
      }
    }

    // Join an existing room
    const joinMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{3,8})\/join$/);
    if (joinMatch && request.method === 'POST') {
      try {
        const code = joinMatch[1].toUpperCase();
        const body = await request.json();
        const stub = env.BINGO_ROOM.getByName(code);
        const result = await stub.joinRoom(body || {});
        return jsonResponse(result, 200);
      } catch (err) {
        return jsonResponse({ error: err.message || 'เข้าห้องไม่สำเร็จ' }, 404);
      }
    }

    // Resume an existing player session after refresh / app reopen
    const resumeMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{3,8})\/resume$/);
    if (resumeMatch && request.method === 'GET') {
      try {
        const code = resumeMatch[1].toUpperCase();
        const playerId = url.searchParams.get('playerId') || '';
        const stub = env.BINGO_ROOM.getByName(code);
        const result = await stub.resumePlayer(playerId);
        return jsonResponse(result, 200);
      } catch (err) {
        return jsonResponse({ error: err.message || 'ไม่พบเซสชันเดิม' }, 404);
      }
    }

    // WebSocket upgrade routed directly to the room's Durable Object
    const wsMatch = pathname.match(/^\/ws\/([A-Za-z0-9]{3,8})$/);
    if (wsMatch) {
      const code = wsMatch[1].toUpperCase();
      const stub = env.BINGO_ROOM.getByName(code);
      return stub.fetch(request);
    }

    return serveEdgeAsset(pathname, url.search);
  },
};
