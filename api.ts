// HTTP client for the BaBaPro File Transfer server.
const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const ROOT = (env.VITE_TRANSFER_API_URL ?? '').replace(/\/$/, '');
export const API = `${ROOT}/api/transfer`;

export function wsUrl(roomId: string): string {
  const base = ROOT || window.location.origin;
  return `${base.replace(/^http/, 'ws')}/api/transfer/ws?roomId=${encodeURIComponent(roomId)}`;
}

export interface Limits {
  maxFileBytes: number;
  chunkBytes: number;
  maxTextChars: number;
}
export interface Participant {
  id: string;
  name: string;
  online: boolean;
  joinedAt: number;
}
export interface FileInfo {
  name: string;
  size: number;
  type: string;
  status: 'uploading' | 'ready' | 'failed';
  percent: number;
}
export interface Item {
  id: string;
  kind: 'text' | 'file';
  senderId: string;
  senderName: string;
  createdAt: number;
  text?: string;
  file?: FileInfo;
}
export interface Session {
  room: { id: string; code: string; createdAt: number };
  me: { id: string; name: string; token: string };
  limits: Limits;
}

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

async function call<T>(method: string, path: string, opts: { session?: Session; body?: unknown; raw?: Blob; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      signal: opts.signal,
      headers: {
        ...(opts.session ? { Authorization: `Bearer ${opts.session.me.token}` } : {}),
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.raw ? { 'Content-Type': 'application/octet-stream' } : {}),
      },
      body: opts.raw ?? (opts.body ? JSON.stringify(opts.body) : undefined),
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'network');
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string } | null)?.error ?? 'server_error');
  return data as T;
}

export const health = (signal?: AbortSignal) => call<{ ok: boolean; limits: Limits }>('GET', '/health', { signal });
export const createRoom = (name: string) => call<Session>('POST', '/rooms', { body: { name } });
export const joinRoom = (target: { code?: string; roomId?: string }, name: string, me?: string) =>
  call<Session>('POST', '/rooms/join', { body: { ...target, name, me } });
export const leaveRoom = (s: Session) => call<{ ok: boolean }>('POST', `/rooms/${s.room.id}/leave`, { session: s });
export const deleteItem = (s: Session, item: Item) =>
  call<{ ok: boolean }>('DELETE', item.kind === 'file' ? `/rooms/${s.room.id}/files/${item.id}` : `/rooms/${s.room.id}/items/${item.id}`, { session: s });
export const fileLink = async (s: Session, itemId: string) => {
  const r = await call<{ url: string }>('GET', `/rooms/${s.room.id}/files/${itemId}/link`, { session: s });
  return `${ROOT}${r.url}`;
};

export const startUpload = (s: Session, f: { name: string; size: number; type: string }) =>
  call<{ fileId: string; chunkBytes: number; totalChunks: number }>('POST', `/rooms/${s.room.id}/files`, { session: s, body: f });
export const putChunk = (s: Session, fileId: string, n: number, blob: Blob, signal?: AbortSignal) =>
  call<{ received: number; total: number }>('PUT', `/rooms/${s.room.id}/files/${fileId}/chunks/${n}`, { session: s, raw: blob, signal });
export const completeUpload = (s: Session, fileId: string) =>
  call<{ item: Item }>('POST', `/rooms/${s.room.id}/files/${fileId}/complete`, { session: s });
