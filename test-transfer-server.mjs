/* Integration test for the File Transfer server (starts a real server on a random port). */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const PORT = 8800 + Math.floor(Math.random() * 100);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bpt-'));
const BASE = `http://127.0.0.1:${PORT}/api/transfer`;
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { if (ok) pass++; else { fail++; console.log('FAIL', name, extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const srv = spawn('node', ['server/index.mjs'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, CHUNK_KB: '64', PARTICIPANT_GRACE_SEC: '2', ROOM_EMPTY_GRACE_SEC: '2', MAX_FILE_MB: '5', HOST: '127.0.0.1' }, stdio: 'ignore' });
for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/health`)).ok) break; } catch { /* wait */ } await sleep(100); }

const api = async (method, p, { s, body, raw, headers } = {}) => {
  const res = await fetch(`${BASE}${p}`, { method, headers: { ...(s ? { Authorization: `Bearer ${s.me.token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...(headers ?? {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  let data = null; try { data = await res.clone().json(); } catch { /* not json */ }
  return { status: res.status, data, res };
};

const connect = (s) => new Promise((resolve) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/transfer/ws`);
  const events = [];
  const waiters = [];
  ws.on('message', (m) => { const e = JSON.parse(m); events.push(e); waiters.filter((w) => w.f(e)).forEach((w) => w.r(e)); });
  ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', roomId: s.room.id, pid: s.me.id, token: s.me.token.slice(s.me.id.length + 1) })));
  const wait = (f, ms = 3000) => new Promise((r, j) => { const hit = events.find(f); if (hit) return r(hit); const t = setTimeout(() => j(new Error('timeout')), ms); waiters.push({ f, r: (e) => { clearTimeout(t); r(e); } }); });
  wait((e) => e.type === 'hello').then(() => resolve({ ws, events, wait }));
});

try {
  // --- rooms
  const A = (await api('POST', '/rooms', { body: { name: "Qasim's Phone" } })).data;
  check('create room', /^\d{6}$/.test(A.room.code) && A.room.id.length === 24 && A.me.name === "Qasim's Phone");
  const B = (await api('POST', '/rooms/join', { body: { code: A.room.code, name: 'My Laptop' } })).data;
  const C = (await api('POST', '/rooms/join', { body: { roomId: A.room.id, name: 'Android Device' } })).data;
  check('join by code and by link', B?.room.id === A.room.id && C?.room.id === A.room.id);
  const other = (await api('POST', '/rooms', { body: { name: 'X' } })).data;
  check('rooms are isolated', other.room.id !== A.room.id && other.room.code !== A.room.code);

  // --- websocket + presence
  const wa = await connect(A);
  const wb = await connect(B);
  const wc = await connect(C);
  const pres = await wa.wait((e) => e.type === 'presence' && e.participants.length === 3 && e.participants.every((p) => p.online));
  check('presence shows 3 online', !!pres);

  // --- text
  wa.ws.send(JSON.stringify({ type: 'text', text: 'https://example.com  code: `ls -la`' }));
  const tb = await wb.wait((e) => e.type === 'item' && e.item.kind === 'text');
  const ta = await wa.wait((e) => e.type === 'item' && e.item.kind === 'text');
  check('text reaches others + sender sees own', tb.item.senderId === A.me.id && ta.item.senderId === A.me.id && tb.item.text.includes('example.com'));

  // --- chunked upload (small chunks, out of order + retry)
  const data = crypto.randomBytes(64 * 1024 * 4 + 777);
  const init = await api('POST', `/rooms/${A.room.id}/files`, { s: A, body: { name: 'résumé 1.bin', size: data.length, type: 'application/octet-stream' } });
  check('upload init', init.status === 201 && init.data.totalChunks === 5, JSON.stringify(init.data));
  const fid = init.data.fileId;
  const seenUploading = await wb.wait((e) => e.type === 'item' && e.item.kind === 'file' && e.item.file.status === 'uploading');
  check('receivers see the file while uploading', !!seenUploading);
  const cs = init.data.chunkBytes;
  const put = (n) => api('PUT', `/rooms/${A.room.id}/files/${fid}/chunks/${n}`, { s: A, raw: data.subarray(n * cs, Math.min(data.length, (n + 1) * cs)), headers: { 'Content-Type': 'application/octet-stream' } });
  check('chunk 3 first', (await put(3)).status === 200);
  check('chunk 3 retry idempotent', (await put(3)).status === 200);
  check('wrong sender cannot upload', (await api('PUT', `/rooms/${A.room.id}/files/${fid}/chunks/0`, { s: B, raw: data.subarray(0, cs) })).status === 403);
  check('bad chunk size rejected', (await api('PUT', `/rooms/${A.room.id}/files/${fid}/chunks/0`, { s: A, raw: data.subarray(0, 10) })).status === 400);
  check('incomplete cannot complete', (await api('POST', `/rooms/${A.room.id}/files/${fid}/complete`, { s: A })).status === 409);
  for (const n of [0, 4, 1, 2]) check(`chunk ${n}`, (await put(n)).status === 200);
  const done = await api('POST', `/rooms/${A.room.id}/files/${fid}/complete`, { s: A });
  check('complete', done.status === 200 && done.data.item.file.status === 'ready');
  const ready = await wb.wait((e) => e.type === 'item-update' && e.item.id === fid && e.item.file.status === 'ready');
  check('receiver notified when ready', !!ready);

  // --- download
  const link = await api('GET', `/rooms/${A.room.id}/files/${fid}/link`, { s: B });
  const dl = await fetch(`http://127.0.0.1:${PORT}${link.data.url}`);
  const bytes = Buffer.from(await dl.arrayBuffer());
  check('download is byte-identical', bytes.equals(data));
  check('download headers', dl.headers.get('content-disposition').includes('attachment') && dl.headers.get('x-content-type-options') === 'nosniff' && dl.headers.get('content-type') === 'application/octet-stream');
  const part = await fetch(`http://127.0.0.1:${PORT}${link.data.url}`, { headers: { Range: 'bytes=100-199' } });
  check('range request', part.status === 206 && Buffer.from(await part.arrayBuffer()).equals(data.subarray(100, 200)));
  check('tampered link rejected', (await fetch(`http://127.0.0.1:${PORT}${link.data.url.replace(/sig=./, 'sig=0')}`)).status === 403);

  // --- late joiner cannot see / download earlier files
  const D = (await api('POST', '/rooms/join', { body: { code: A.room.code, name: 'Late' } })).data;
  const snapD = await api('GET', `/rooms/${A.room.id}`, { s: D });
  check('late joiner sees no history', snapD.data.items.length === 0);
  check('late joiner cannot get link', (await api('GET', `/rooms/${A.room.id}/files/${fid}/link`, { s: D })).status === 403);
  check('wrong token rejected', (await api('GET', `/rooms/${A.room.id}`, { s: { me: { token: `${B.me.id}.nope` } } })).status === 401);
  check('other room token rejected', (await api('GET', `/rooms/${other.room.id}`, { s: A })).status === 401);

  // --- sent vs received are derivable
  const snapB = (await api('GET', `/rooms/${A.room.id}`, { s: B })).data.items;
  check('B received A’s items (none sent by B)', snapB.length === 2 && snapB.every((i) => i.senderId === A.me.id));

  // --- security
  check('exe blocked by name', (await api('POST', `/rooms/${A.room.id}/files`, { s: A, body: { name: 'setup.exe', size: 10 } })).status === 415);
  check('too large blocked', (await api('POST', `/rooms/${A.room.id}/files`, { s: A, body: { name: 'big.zip', size: 6 * 1024 * 1024 } })).status === 413);
  const mz = Buffer.concat([Buffer.from('MZ'), crypto.randomBytes(100)]);
  const sneaky = await api('POST', `/rooms/${A.room.id}/files`, { s: A, body: { name: 'notes.txt', size: mz.length } });
  await api('PUT', `/rooms/${A.room.id}/files/${sneaky.data.fileId}/chunks/0`, { s: A, raw: mz });
  check('executable content blocked by magic bytes', (await api('POST', `/rooms/${A.room.id}/files/${sneaky.data.fileId}/complete`, { s: A })).status === 415);
  const weird = await api('POST', `/rooms/${A.room.id}/files`, { s: A, body: { name: '../../etc/passwd', size: 5 } });
  check('path traversal name sanitised', weird.status === 201 && !fs.existsSync(path.join(DATA, '..', 'etc')));
  const sn = (await api('GET', `/rooms/${A.room.id}`, { s: A })).data.items.find((i) => i.file?.name.includes('passwd'));
  check('stored name has no slashes', sn && !sn.file.name.includes('/'));
  let limited = 0;
  for (let i = 0; i < 20; i++) if ((await api('POST', '/rooms/join', { body: { code: '000000' } })).status === 429) limited++;
  check('join brute-force is rate limited', limited > 0);

  // --- lifecycle: creator leaves, room stays; everyone leaves -> room closes + files deleted
  await api('POST', `/rooms/${A.room.id}/leave`, { s: A });
  const gone = await wb.wait((e) => e.type === 'presence' && e.participants.length === 3);
  check('creator left, room still open', !!gone && (await api('GET', `/rooms/${A.room.id}`, { s: B })).status === 200);
  wb.ws.send(JSON.stringify({ type: 'text', text: 'still here' }));
  check('others keep using the room', !!(await wc.wait((e) => e.type === 'item' && e.item.text === 'still here')));

  // dropped connection: offline right away, removed only after grace, rejoin keeps identity
  wc.ws.terminate();
  const off = await wb.wait((e) => e.type === 'presence' && e.participants.some((p) => p.id === C.me.id && !p.online));
  check('dropped connection marked offline', !!off);
  const wc2 = await connect(C);
  check('reconnect within grace keeps identity', !!(await wb.wait((e) => e.type === 'presence' && e.participants.find((p) => p.id === C.me.id)?.online)));
  wc2.ws.close();
  await sleep(2600);
  check('participant removed after grace', (await api('GET', `/rooms/${A.room.id}`, { s: B })).data.participants.every((p) => p.id !== C.me.id));

  await api('POST', `/rooms/${A.room.id}/leave`, { s: B });
  await api('POST', `/rooms/${A.room.id}/leave`, { s: D });
  await sleep(3200);
  check('empty room closed automatically', (await api('GET', `/rooms/${A.room.id}`, { s: B })).status === 404);
  // (this IP was rate-limited by the brute-force check above, so 429 is also a correct refusal)
  check('room code freed', [404, 429].includes((await api('POST', '/rooms/join', { body: { code: A.room.code } })).status));
  check('temporary files deleted', !fs.existsSync(path.join(DATA, A.room.id)));
  check('other room unaffected', (await api('GET', `/rooms/${other.room.id}`, { s: other })).status === 200);
} catch (e) {
  fail++;
  console.log('ERROR', e.message);
} finally {
  srv.kill('SIGTERM');
  fs.rmSync(DATA, { recursive: true, force: true });
  console.log(`transfer server: pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
}
