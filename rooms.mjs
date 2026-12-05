// Room state: participants, shared items (text + files), presence and cleanup.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';

const rooms = new Map(); // roomId -> room
const codes = new Map(); // 6-digit code -> roomId

export const stats = () => ({ rooms: rooms.size, participants: [...rooms.values()].reduce((n, r) => n + r.participants.size, 0) });
const rid = () => crypto.randomBytes(12).toString('hex');
const secret = config.secret || crypto.randomBytes(32).toString('hex');

export function cleanName(name, fallback = 'Device') {
  const s = String(name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 32);
  return s || fallback;
}

export function safeFileName(name) {
  let n = String(name ?? 'file').replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').trim();
  if (!n) n = 'file';
  if (n.length > 180) {
    const dot = n.lastIndexOf('.');
    const ext = dot > 0 && n.length - dot <= 12 ? n.slice(dot) : '';
    n = n.slice(0, 180 - ext.length) + ext;
  }
  return n;
}

function newCode() {
  for (let i = 0; i < 50; i++) {
    const c = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    if (!codes.has(c)) return c;
  }
  throw Object.assign(new Error('busy'), { code: 'server_busy' });
}

export function getRoom(id) {
  return rooms.get(id);
}
export function roomByCode(code) {
  const id = codes.get(String(code));
  return id ? rooms.get(id) : undefined;
}

export function createRoom(name) {
  if (rooms.size >= config.maxRooms) throw Object.assign(new Error('full'), { code: 'server_busy' });
  const room = {
    id: rid(),
    code: newCode(),
    createdAt: Date.now(),
    participants: new Map(),
    items: [],
    files: new Map(),
    reserved: 0,
    emptyTimer: null,
  };
  rooms.set(room.id, room);
  codes.set(room.code, room.id);
  fs.mkdirSync(path.join(config.dataDir, room.id), { recursive: true });
  const me = addParticipant(room, name);
  return { room, me };
}

export function addParticipant(room, name) {
  if (room.participants.size >= config.maxParticipants) throw Object.assign(new Error('full'), { code: 'room_full' });
  const p = {
    id: crypto.randomBytes(6).toString('hex'),
    token: crypto.randomBytes(24).toString('base64url'),
    name: cleanName(name),
    joinedAt: Date.now(),
    sockets: new Set(),
    removeTimer: null,
  };
  room.participants.set(p.id, p);
  if (room.emptyTimer) {
    clearTimeout(room.emptyTimer);
    room.emptyTimer = null;
  }
  broadcastPresence(room);
  return p;
}

export function authParticipant(room, pid, token) {
  const p = room?.participants.get(String(pid));
  if (!p) return null;
  const a = Buffer.from(p.token);
  const b = Buffer.from(String(token ?? ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? p : null;
}

export const publicParticipants = (room) =>
  [...room.participants.values()].map((p) => ({ id: p.id, name: p.name, online: p.sockets.size > 0, joinedAt: p.joinedAt }));

const visible = (item, pid) => item.senderId === pid || item.recipients.has(pid);
export const publicItem = (item) => ({
  id: item.id,
  kind: item.kind,
  senderId: item.senderId,
  senderName: item.senderName,
  createdAt: item.createdAt,
  ...(item.kind === 'text' ? { text: item.text } : { file: { name: item.file.name, size: item.file.size, type: item.file.type, status: item.file.status, percent: item.file.percent } }),
});
export const itemsFor = (room, pid) => room.items.filter((i) => visible(i, pid)).map(publicItem);

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}
export function sendTo(p, msg) {
  for (const ws of p.sockets) send(ws, msg);
}
export function broadcast(room, msg) {
  for (const p of room.participants.values()) sendTo(p, msg);
}
export function broadcastPresence(room) {
  broadcast(room, { type: 'presence', participants: publicParticipants(room) });
}
export function broadcastItem(room, item, type = 'item') {
  const payload = { type, item: publicItem(item) };
  for (const p of room.participants.values()) if (visible(item, p.id)) sendTo(p, payload);
}

export function addText(room, p, text) {
  if (room.items.length >= config.maxItemsPerRoom) throw Object.assign(new Error('limit'), { code: 'room_limit' });
  const item = {
    id: rid(),
    kind: 'text',
    senderId: p.id,
    senderName: p.name,
    createdAt: Date.now(),
    text: String(text).slice(0, config.maxTextChars),
    recipients: new Set(room.participants.keys()),
  };
  room.items.push(item);
  broadcastItem(room, item);
  return item;
}

export function removeItem(room, p, itemId) {
  const i = room.items.findIndex((x) => x.id === itemId && x.senderId === p.id);
  if (i < 0) return false;
  const [item] = room.items.splice(i, 1);
  if (item.kind === 'file') dropFile(room, item);
  broadcast(room, { type: 'item-removed', id: item.id });
  return true;
}

export function dropFile(room, item) {
  const f = item.file;
  if (!f || f.dropped) return;
  f.dropped = true;
  room.reserved = Math.max(0, room.reserved - f.size);
  room.files.delete(item.id);
  for (const ext of ['part', 'bin']) fs.rm(path.join(config.dataDir, room.id, `${item.id}.${ext}`), { force: true }, () => undefined);
}

// ---- presence / lifecycle
export function socketOpened(room, p, ws) {
  p.sockets.add(ws);
  if (p.removeTimer) {
    clearTimeout(p.removeTimer);
    p.removeTimer = null;
  }
  broadcastPresence(room);
}

export function socketClosed(room, p, ws) {
  p.sockets.delete(ws);
  if (!room.participants.has(p.id)) return;
  broadcastPresence(room);
  if (p.sockets.size === 0 && !p.removeTimer) {
    p.removeTimer = setTimeout(() => removeParticipant(room, p.id), config.participantGraceMs);
  }
}

export function removeParticipant(room, pid) {
  const p = room.participants.get(pid);
  if (!p) return;
  if (p.removeTimer) clearTimeout(p.removeTimer);
  for (const ws of p.sockets) ws.close(1000, 'left');
  room.participants.delete(pid);
  broadcastPresence(room);
  if (room.participants.size === 0 && !room.emptyTimer) {
    room.emptyTimer = setTimeout(() => closeRoom(room.id, 'empty'), config.roomEmptyGraceMs);
  }
}

export function closeRoom(id, reason = 'closed') {
  const room = rooms.get(id);
  if (!room) return;
  if (room.emptyTimer) clearTimeout(room.emptyTimer);
  for (const p of room.participants.values()) {
    if (p.removeTimer) clearTimeout(p.removeTimer);
    sendTo(p, { type: 'room-closed', reason });
    for (const ws of p.sockets) ws.close(1000, 'room closed');
  }
  rooms.delete(id);
  codes.delete(room.code);
  fs.rm(path.join(config.dataDir, id), { recursive: true, force: true }, () => undefined);
}

// ---- signed download links
export function signDownload(roomId, itemId, pid, ttlMs = 10 * 60_000) {
  const exp = Date.now() + ttlMs;
  const sig = crypto.createHmac('sha256', secret).update(`${roomId}.${itemId}.${pid}.${exp}`).digest('hex');
  return { exp, sig };
}
export function checkDownload(roomId, itemId, pid, exp, sig) {
  if (!(Number(exp) > Date.now())) return false;
  const good = crypto.createHmac('sha256', secret).update(`${roomId}.${itemId}.${pid}.${exp}`).digest('hex');
  const a = Buffer.from(good);
  const b = Buffer.from(String(sig ?? ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---- janitor: stale uploads, over-age rooms
export function startJanitor() {
  fs.rmSync(config.dataDir, { recursive: true, force: true });
  fs.mkdirSync(config.dataDir, { recursive: true });
  const t = setInterval(() => {
    const now = Date.now();
    for (const room of [...rooms.values()]) {
      if (now - room.createdAt > config.roomMaxAgeMs) {
        closeRoom(room.id, 'expired');
        continue;
      }
      for (const item of [...room.items]) {
        if (item.kind === 'file' && item.file.status === 'uploading' && now - item.file.lastActivity > config.uploadStaleMs) {
          room.items.splice(room.items.indexOf(item), 1);
          dropFile(room, item);
          broadcast(room, { type: 'item-removed', id: item.id });
        }
      }
    }
  }, 30_000);
  t.unref();
}
