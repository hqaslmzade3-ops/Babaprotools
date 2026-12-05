// BaBaPro File Transfer server: HTTP API + WebSocket, temporary disk storage, optional static hosting of the built site.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { config } from './config.mjs';
import { hit, peek } from './limits.mjs';
import * as R from './rooms.mjs';

const API = '/api/transfer';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' };

const clientIp = (req) => {
  if (config.trustProxy) {
    const f = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
    if (f) return f;
  }
  return req.socket.remoteAddress ?? 'unknown';
};

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function corsHeaders(req, res) {
  const origin = req.headers.origin;
  if (!origin || !config.corsOrigins.length) return;
  if (config.corsOrigins.includes('*') || config.corsOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(data), 'Cache-Control': 'no-store' });
  res.end(data);
}

async function readBody(req, limit) {
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > limit) throw new HttpError(413, 'too_large');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  const buf = await readBody(req, 16 * 1024);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'bad_json');
  }
}

function auth(req, room) {
  const h = String(req.headers.authorization ?? '');
  const m = h.match(/^Bearer ([0-9a-f]+)\.(.+)$/);
  const p = m ? R.authParticipant(room, m[1], m[2]) : null;
  if (!p) throw new HttpError(401, 'unauthorized');
  return p;
}

const sessionOf = (room, p) => ({
  room: { id: room.id, code: room.code, createdAt: room.createdAt },
  me: { id: p.id, name: p.name, token: `${p.id}.${p.token}` },
  limits: { maxFileBytes: config.maxFileBytes, chunkBytes: config.chunkBytes, maxTextChars: config.maxTextChars },
});

function looksExecutable(buf) {
  if (buf.length < 4) return false;
  const [a, b, c, d] = buf;
  if (a === 0x4d && b === 0x5a) return true; // MZ (Windows PE)
  if (a === 0x7f && b === 0x45 && c === 0x4c && d === 0x46) return true; // ELF
  const m = buf.readUInt32BE(0);
  return [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(m); // Mach-O
}

async function handleApi(req, res, url) {
  const ip = clientIp(req);
  if (!hit(`api:${ip}`, config.apiPerMinute, 60_000)) throw new HttpError(429, 'rate_limited');
  const parts = url.pathname.slice(API.length).split('/').filter(Boolean);
  const method = req.method;

  if (method === 'GET' && parts[0] === 'health') return json(res, 200, { ok: true, ...R.stats(), limits: { maxFileBytes: config.maxFileBytes, chunkBytes: config.chunkBytes } });

  if (parts[0] !== 'rooms') throw new HttpError(404, 'not_found');

  // POST /rooms
  if (method === 'POST' && parts.length === 1) {
    if (!hit(`create:${ip}`, config.createRoomPerHour, 3_600_000)) throw new HttpError(429, 'rate_limited');
    const body = await readJson(req);
    try {
      const { room, me } = R.createRoom(body.name);
      return json(res, 201, sessionOf(room, me));
    } catch (e) {
      throw new HttpError(503, e.code ?? 'server_busy');
    }
  }

  // POST /rooms/join
  if (method === 'POST' && parts[1] === 'join') {
    if (peek(`joinfail:${ip}`, 600_000) >= config.joinFailsPer10Min) throw new HttpError(429, 'rate_limited');
    const body = await readJson(req);
    const room = body.code ? R.roomByCode(String(body.code).replace(/\D/g, '')) : R.getRoom(String(body.roomId ?? ''));
    if (!room) {
      hit(`joinfail:${ip}`, 1e9, 600_000);
      throw new HttpError(404, 'room_not_found');
    }
    // returning participant (page refresh / reconnect)
    if (body.me && typeof body.me === 'string') {
      const [pid, ...rest] = body.me.split('.');
      const existing = R.authParticipant(room, pid, rest.join('.'));
      if (existing) {
        if (body.name) existing.name = R.cleanName(body.name, existing.name);
        return json(res, 200, sessionOf(room, existing));
      }
    }
    try {
      return json(res, 200, sessionOf(room, R.addParticipant(room, body.name)));
    } catch (e) {
      throw new HttpError(409, e.code ?? 'room_full');
    }
  }

  const room = R.getRoom(parts[1]);
  if (!room) throw new HttpError(404, 'room_not_found');
  const sub = parts[2];

  // signed download (no bearer header: used by plain links)
  if (method === 'GET' && sub === 'files' && parts[4] === 'download') {
    const pid = url.searchParams.get('pid');
    if (!R.checkDownload(room.id, parts[3], pid, url.searchParams.get('exp'), url.searchParams.get('sig'))) throw new HttpError(403, 'forbidden');
    return download(req, res, room, parts[3], pid);
  }

  const me = auth(req, room);
  me.lastHttp = Date.now();

  if (method === 'GET' && parts.length === 2) {
    return json(res, 200, { room: { id: room.id, code: room.code }, participants: R.publicParticipants(room), items: R.itemsFor(room, me.id) });
  }

  if (method === 'POST' && sub === 'leave') {
    R.removeParticipant(room, me.id);
    return json(res, 200, { ok: true });
  }

  if (sub === 'files') {
    // POST /rooms/:id/files  (start an upload)
    if (method === 'POST' && parts.length === 3) {
      const body = await readJson(req);
      const size = Number(body.size);
      const name = R.safeFileName(body.name);
      if (!Number.isFinite(size) || size < 0 || !Number.isInteger(size)) throw new HttpError(400, 'bad_size');
      if (size === 0) throw new HttpError(400, 'empty_file');
      if (size > config.maxFileBytes) throw new HttpError(413, 'file_too_large');
      if (room.files.size >= config.maxFilesPerRoom || room.items.length >= config.maxItemsPerRoom) throw new HttpError(409, 'room_limit');
      if (room.reserved + size > config.roomStorageBytes) throw new HttpError(507, 'storage_full');
      const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
      if (config.blockExecutables && config.blockedExtensions.has(ext)) throw new HttpError(415, 'file_blocked');
      const itemId = R.safeFileName(Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^a-z0-9]/gi, '');
      const total = Math.ceil(size / config.chunkBytes);
      const item = {
        id: itemId,
        kind: 'file',
        senderId: me.id,
        senderName: me.name,
        createdAt: Date.now(),
        recipients: new Set(room.participants.keys()),
        file: { name, size, type: String(body.type ?? '').slice(0, 100), status: 'uploading', percent: 0, total, received: new Set(), lastActivity: Date.now(), lastBroadcast: 0 },
      };
      const fp = path.join(config.dataDir, room.id, `${itemId}.part`);
      const fh = await fs.promises.open(fp, 'w');
      await fh.truncate(size);
      await fh.close();
      room.reserved += size;
      room.items.push(item);
      room.files.set(itemId, item);
      R.broadcastItem(room, item);
      return json(res, 201, { fileId: itemId, chunkBytes: config.chunkBytes, totalChunks: total });
    }

    const item = room.files.get(parts[3]);
    if (!item || item.file.dropped) throw new HttpError(404, 'file_not_found');

    // PUT /rooms/:id/files/:fid/chunks/:n
    if (method === 'PUT' && parts[4] === 'chunks') {
      if (item.senderId !== me.id) throw new HttpError(403, 'forbidden');
      if (item.file.status !== 'uploading') throw new HttpError(409, 'not_uploading');
      const n = Number(parts[5]);
      const f = item.file;
      if (!Number.isInteger(n) || n < 0 || n >= f.total) throw new HttpError(400, 'bad_chunk');
      const expected = n === f.total - 1 ? f.size - n * config.chunkBytes : config.chunkBytes;
      const buf = await readBody(req, expected + 1);
      if (buf.length !== expected) throw new HttpError(400, 'bad_chunk_size');
      const fh = await fs.promises.open(path.join(config.dataDir, room.id, `${item.id}.part`), 'r+');
      try {
        await fh.write(buf, 0, buf.length, n * config.chunkBytes);
      } finally {
        await fh.close();
      }
      f.received.add(n);
      f.lastActivity = Date.now();
      f.percent = Math.min(99, Math.floor((f.received.size / f.total) * 100));
      if (Date.now() - f.lastBroadcast > 250) {
        f.lastBroadcast = Date.now();
        R.broadcastItem(room, item, 'item-update');
      }
      return json(res, 200, { received: f.received.size, total: f.total });
    }

    // POST /rooms/:id/files/:fid/complete
    if (method === 'POST' && parts[4] === 'complete') {
      if (item.senderId !== me.id) throw new HttpError(403, 'forbidden');
      const f = item.file;
      if (f.received.size !== f.total) throw new HttpError(409, 'incomplete');
      const part = path.join(config.dataDir, room.id, `${item.id}.part`);
      const st = await fs.promises.stat(part);
      if (st.size !== f.size) throw new HttpError(409, 'size_mismatch');
      if (config.blockExecutables) {
        const fh = await fs.promises.open(part, 'r');
        const head = Buffer.alloc(8);
        await fh.read(head, 0, 8, 0);
        await fh.close();
        if (looksExecutable(head)) {
          room.items.splice(room.items.indexOf(item), 1);
          R.dropFile(room, item);
          R.broadcast(room, { type: 'item-removed', id: item.id });
          throw new HttpError(415, 'file_blocked');
        }
      }
      await fs.promises.rename(part, path.join(config.dataDir, room.id, `${item.id}.bin`));
      f.status = 'ready';
      f.percent = 100;
      R.broadcastItem(room, item, 'item-update');
      return json(res, 200, { item: R.publicItem(item) });
    }

    // GET /rooms/:id/files/:fid/link
    if (method === 'GET' && parts[4] === 'link') {
      if (!(item.senderId === me.id || item.recipients.has(me.id))) throw new HttpError(403, 'forbidden');
      if (item.file.status !== 'ready') throw new HttpError(409, 'not_ready');
      const { exp, sig } = R.signDownload(room.id, item.id, me.id);
      return json(res, 200, { url: `${API}/rooms/${room.id}/files/${item.id}/download?pid=${me.id}&exp=${exp}&sig=${sig}` });
    }

    // DELETE /rooms/:id/files/:fid
    if (method === 'DELETE' && parts.length === 4) {
      if (!R.removeItem(room, me, item.id)) throw new HttpError(403, 'forbidden');
      return json(res, 200, { ok: true });
    }
  }

  // DELETE /rooms/:id/items/:itemId (text)
  if (method === 'DELETE' && sub === 'items' && parts[3]) {
    if (!R.removeItem(room, me, parts[3])) throw new HttpError(404, 'not_found');
    return json(res, 200, { ok: true });
  }

  throw new HttpError(404, 'not_found');
}

function download(req, res, room, itemId, pid) {
  const item = room.files.get(itemId);
  const p = room.participants.get(pid);
  if (!item || !p || item.file.status !== 'ready' || !(item.senderId === pid || item.recipients.has(pid))) throw new HttpError(404, 'file_not_found');
  const file = path.join(config.dataDir, room.id, `${item.id}.bin`);
  const size = item.file.size;
  let start = 0;
  let end = size - 1;
  let status = 200;
  const range = String(req.headers.range ?? '').match(/^bytes=(\d*)-(\d*)$/);
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    } else {
      start = Math.max(0, size - Number(range[2]));
    }
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    status = 206;
  }
  const ascii = item.file.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  res.writeHead(status, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': end - start + 1,
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(item.file.name)}`,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
    ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
  });
  const stream = fs.createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

function serveStatic(req, res, url) {
  if (!fs.existsSync(path.join(config.staticDir, 'index.html'))) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('BaBaPro Transfer server is running. Build the site (npm run build) to serve it from here.');
  }
  let rel = decodeURIComponent(url.pathname);
  let file = path.normalize(path.join(config.staticDir, rel));
  if (!file.startsWith(config.staticDir)) {
    res.writeHead(403);
    return res.end();
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(config.staticDir, 'index.html');
  const ext = path.extname(file).toLowerCase();
  const isHtml = ext === '.html';
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...(isHtml ? { 'X-Frame-Options': 'SAMEORIGIN' } : {}),
  });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  corsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  try {
    if (url.pathname.startsWith(API)) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed');
    return serveStatic(req, res, url);
  } catch (e) {
    if (res.headersSent) return res.destroy();
    if (e instanceof HttpError) return json(res, e.status, { error: e.code });
    console.error('[transfer] unexpected error:', e?.message ?? e);
    return json(res, 500, { error: 'server_error' });
  }
});
server.requestTimeout = 10 * 60_000;
server.headersTimeout = 30_000;

// ---------------------------------------------------------------- WebSocket
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const origin = req.headers.origin;
  const sameHost = origin && new URL(origin).host === req.headers.host;
  const allowed = !origin || sameHost || config.corsOrigins.includes('*') || config.corsOrigins.includes(origin);
  if (url.pathname !== `${API}/ws` || !allowed || !hit(`ws:${clientIp(req)}`, 120, 60_000)) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws) => {
  let room = null;
  let me = null;
  let msgs = [];
  ws.isAlive = true;
  const authTimer = setTimeout(() => ws.close(1008, 'auth timeout'), 10_000);
  ws.on('pong', () => (ws.isAlive = true));

  ws.on('message', (raw) => {
    const now = Date.now();
    msgs = msgs.filter((t) => now - t < 10_000);
    if (msgs.push(now) > 60) return ws.close(1008, 'rate limited');
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!room) {
      if (msg.type !== 'auth') return;
      const r = R.getRoom(String(msg.roomId ?? ''));
      const p = r && R.authParticipant(r, msg.pid, msg.token);
      if (!r || !p) {
        ws.send(JSON.stringify({ type: 'error', code: r ? 'unauthorized' : 'room_not_found' }));
        return ws.close(1008, 'unauthorized');
      }
      clearTimeout(authTimer);
      room = r;
      me = p;
      R.socketOpened(room, me, ws);
      ws.send(JSON.stringify({ type: 'hello', me: { id: me.id, name: me.name }, room: { id: room.id, code: room.code }, participants: R.publicParticipants(room), items: R.itemsFor(room, me.id), serverTime: Date.now() }));
      return;
    }
    if (msg.type === 'ping') return ws.send(JSON.stringify({ type: 'pong', t: msg.t }));
    if (msg.type === 'text') {
      const text = typeof msg.text === 'string' ? msg.text : '';
      if (!text.trim()) return;
      if (!hit(`text:${me.id}`, 40, 60_000)) return ws.send(JSON.stringify({ type: 'error', code: 'rate_limited' }));
      try {
        R.addText(room, me, text);
      } catch (e) {
        ws.send(JSON.stringify({ type: 'error', code: e.code ?? 'error' }));
      }
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimer);
    if (room && me) R.socketClosed(room, me, ws);
  });
  ws.on('error', () => ws.terminate());
});

// drop half-open connections: ping every 15s, terminate if no pong
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 15_000).unref();

R.startJanitor();
server.listen(config.port, config.host, () => {
  console.log(`[transfer] listening on http://${config.host}:${config.port}  (data: ${config.dataDir})`);
});

const stop = () => {
  console.log('[transfer] shutting down, removing temporary files');
  server.close();
  import('node:fs').then((f) => f.rmSync(config.dataDir, { recursive: true, force: true }));
  setTimeout(() => process.exit(0), 300).unref();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
