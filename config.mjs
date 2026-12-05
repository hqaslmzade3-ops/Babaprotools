// All server settings come from environment variables (see .env.example).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const num = (name, def) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : def;
};
const list = (name) => (process.env[name] ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export const config = {
  port: num('PORT', 8787),
  host: process.env.HOST || '0.0.0.0',
  dataDir: path.resolve(process.env.DATA_DIR || path.join(here, 'data')),
  staticDir: path.resolve(process.env.STATIC_DIR || path.join(here, '..', 'dist')),
  corsOrigins: list('CORS_ORIGIN'),
  trustProxy: process.env.TRUST_PROXY === '1',
  secret: process.env.SERVER_SECRET || '',
  maxFileBytes: num('MAX_FILE_MB', 500) * 1024 * 1024,
  chunkBytes: num('CHUNK_KB', 2048) * 1024,
  roomStorageBytes: num('ROOM_STORAGE_MB', 2048) * 1024 * 1024,
  maxParticipants: num('MAX_PARTICIPANTS', 12),
  maxFilesPerRoom: num('MAX_FILES_PER_ROOM', 200),
  maxItemsPerRoom: num('MAX_ITEMS_PER_ROOM', 1000),
  maxTextChars: num('MAX_TEXT_CHARS', 20000),
  maxRooms: num('MAX_ROOMS', 500),
  participantGraceMs: num('PARTICIPANT_GRACE_SEC', 30) * 1000,
  roomEmptyGraceMs: num('ROOM_EMPTY_GRACE_SEC', 30) * 1000,
  roomMaxAgeMs: num('ROOM_MAX_AGE_HOURS', 24) * 3600 * 1000,
  uploadStaleMs: num('UPLOAD_STALE_SEC', 900) * 1000,
  createRoomPerHour: num('CREATE_ROOM_PER_HOUR', 20),
  joinFailsPer10Min: num('JOIN_FAILS_PER_10MIN', 15),
  apiPerMinute: num('API_PER_MIN', 1500),
  blockExecutables: process.env.BLOCK_EXECUTABLES !== '0',
  blockedExtensions: new Set(
    (process.env.BLOCK_EXTENSIONS || 'exe,msi,bat,cmd,com,scr,pif,vbs,vbe,wsf,hta,cpl,dll,lnk,reg')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  ),
};
