import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, completeUpload, deleteItem, fileLink, leaveRoom, putChunk, startUpload, wsUrl } from './api';
import type { Item, Participant, Session } from './api';
import { clearSession } from './identity';

export type Conn = 'connecting' | 'online' | 'reconnecting' | 'closed';

export interface LocalUpload {
  percent: number;
  status: 'uploading' | 'failed' | 'done';
  error?: string;
}

interface Hooks {
  onItem?: (item: Item, mine: boolean) => void;
  onReady?: (item: Item, mine: boolean) => void;
  onPresence?: (joined: string[], left: string[]) => void;
}

const HEARTBEAT_MS = 15_000;

export function useRoom(session: Session, hooks: Hooks = {}) {
  const [items, setItems] = useState<Item[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [conn, setConn] = useState<Conn>('connecting');
  const [closedReason, setClosedReason] = useState<string | null>(null);
  const [uploads, setUploads] = useState<Record<string, LocalUpload>>({});
  const hooksRef = useRef(hooks);
  hooksRef.current = hooks;
  const wsRef = useRef<WebSocket | null>(null);
  const aborts = useRef<Map<string, AbortController>>(new Map());
  const knownPeople = useRef<Set<string> | null>(null);
  const meId = session.me.id;

  // ---- socket with heartbeat + automatic reconnect
  useEffect(() => {
    let stopped = false;
    let attempt = 0;
    let timer: number | undefined;
    let beat: number | undefined;
    let pongTimer: number | undefined;

    const cleanupTimers = () => {
      window.clearInterval(beat);
      window.clearTimeout(pongTimer);
    };

    const connect = () => {
      if (stopped) return;
      setConn((c) => (c === 'online' ? 'reconnecting' : c === 'closed' ? c : attempt === 0 ? 'connecting' : 'reconnecting'));
      const ws = new WebSocket(wsUrl(session.room.id));
      wsRef.current = ws;
      ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', roomId: session.room.id, pid: session.me.id, token: session.me.token.slice(session.me.id.length + 1) }));
      ws.onmessage = (ev) => {
        let m: { type: string; [k: string]: unknown };
        try {
          m = JSON.parse(ev.data);
        } catch {
          return;
        }
        switch (m.type) {
          case 'hello': {
            attempt = 0;
            setConn('online');
            setItems(m.items as Item[]);
            const list = m.participants as Participant[];
            setParticipants(list);
            knownPeople.current = new Set(list.map((p) => p.id));
            cleanupTimers();
            beat = window.setInterval(() => {
              if (ws.readyState !== 1) return;
              ws.send(JSON.stringify({ type: 'ping', t: Date.now() }));
              window.clearTimeout(pongTimer);
              pongTimer = window.setTimeout(() => ws.close(), 10_000);
            }, HEARTBEAT_MS);
            break;
          }
          case 'pong':
            window.clearTimeout(pongTimer);
            break;
          case 'presence': {
            const list = m.participants as Participant[];
            const prev = knownPeople.current;
            const now = new Set(list.map((p) => p.id));
            if (prev) {
              const joined = list.filter((p) => !prev.has(p.id) && p.id !== meId).map((p) => p.name);
              const left = [...prev].filter((id) => !now.has(id));
              if (joined.length || left.length) {
                const names = new Map(participantsRef.current.map((p) => [p.id, p.name]));
                hooksRef.current.onPresence?.(joined, left.map((id) => names.get(id) ?? '?'));
              }
            }
            knownPeople.current = now;
            setParticipants(list);
            break;
          }
          case 'item': {
            const item = m.item as Item;
            setItems((prev) => (prev.some((i) => i.id === item.id) ? prev.map((i) => (i.id === item.id ? item : i)) : [...prev, item]));
            hooksRef.current.onItem?.(item, item.senderId === meId);
            break;
          }
          case 'item-update': {
            const item = m.item as Item;
            setItems((prev) => prev.map((i) => (i.id === item.id ? item : i)));
            if (item.file?.status === 'ready') hooksRef.current.onReady?.(item, item.senderId === meId);
            break;
          }
          case 'item-removed':
            setItems((prev) => prev.filter((i) => i.id !== m.id));
            break;
          case 'room-closed':
            stopped = true;
            clearSession(session.room.id);
            setClosedReason(String(m.reason ?? 'closed'));
            setConn('closed');
            break;
          case 'error':
            if (m.code === 'unauthorized' || m.code === 'room_not_found') {
              stopped = true;
              clearSession(session.room.id);
              setClosedReason('closed');
              setConn('closed');
            }
            break;
        }
      };
      ws.onclose = () => {
        cleanupTimers();
        if (stopped) return;
        setConn('reconnecting');
        attempt++;
        timer = window.setTimeout(connect, Math.min(10_000, 800 * 2 ** Math.min(attempt, 4)));
      };
      ws.onerror = () => ws.close();
    };

    const onOnline = () => {
      if (stopped) return;
      window.clearTimeout(timer);
      if (!wsRef.current || wsRef.current.readyState > 1) connect();
    };
    window.addEventListener('online', onOnline);
    connect();
    return () => {
      stopped = true;
      window.removeEventListener('online', onOnline);
      window.clearTimeout(timer);
      cleanupTimers();
      wsRef.current?.close();
    };
  }, [session, meId]);

  const participantsRef = useRef<Participant[]>([]);
  participantsRef.current = participants;

  // ---- text
  const sendText = useCallback((text: string): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1 || !text.trim()) return false;
    ws.send(JSON.stringify({ type: 'text', text }));
    return true;
  }, []);

  // ---- chunked upload (parallel chunks, retries, resumes after offline)
  const runUpload = useCallback(
    async (file: File, existing?: { fileId: string; chunkBytes: number; totalChunks: number }, done?: Set<number>) => {
      let info = existing;
      const key = info?.fileId ?? `tmp-${file.name}-${file.size}-${Date.now()}`;
      const setState = (id: string, patch: Partial<LocalUpload>) => setUploads((u) => ({ ...u, [id]: { ...({ percent: 0, status: 'uploading' } as LocalUpload), ...u[id], ...patch } }));
      try {
        if (!info) info = await startUpload(session, { name: file.name, size: file.size, type: file.type });
        const id = info.fileId;
        const ctrl = new AbortController();
        aborts.current.set(id, ctrl);
        setState(id, { percent: 0, status: 'uploading', error: undefined });
        const finished = done ?? new Set<number>();
        const queue = Array.from({ length: info.totalChunks }, (_, i) => i).filter((i) => !finished.has(i));
        let failure: unknown = null;
        const worker = async () => {
          while (queue.length && !failure) {
            const n = queue.shift()!;
            const blob = file.slice(n * info!.chunkBytes, Math.min(file.size, (n + 1) * info!.chunkBytes));
            for (let attempt = 0; ; attempt++) {
              try {
                if (!navigator.onLine) await new Promise<void>((r) => window.addEventListener('online', () => r(), { once: true }));
                await putChunk(session, id, n, blob, ctrl.signal);
                break;
              } catch (e) {
                if ((e as Error).name === 'AbortError') throw e;
                const permanent = e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;
                if (permanent || attempt >= 6) throw e;
                await new Promise((r) => setTimeout(r, Math.min(8000, 600 * 2 ** attempt)));
              }
            }
            finished.add(n);
            setState(id, { percent: Math.min(99, Math.floor((finished.size / info!.totalChunks) * 100)) });
          }
        };
        try {
          await Promise.all([worker(), worker(), worker()]);
        } catch (e) {
          failure = e;
          throw e;
        }
        await completeUpload(session, id);
        setState(id, { percent: 100, status: 'done' });
        aborts.current.delete(id);
        retryable.current.delete(id);
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        const code = e instanceof ApiError ? e.code : 'network';
        const id = info?.fileId ?? key;
        retryable.current.set(id, { file, info, done });
        setState(id, { status: 'failed', error: code });
        throw e;
      }
    },
    [session],
  );
  const retryable = useRef<Map<string, { file: File; info?: { fileId: string; chunkBytes: number; totalChunks: number }; done?: Set<number> }>>(new Map());

  const sendFiles = useCallback(
    async (files: File[]): Promise<{ file: File; code: string }[]> => {
      const errors: { file: File; code: string }[] = [];
      for (const f of files) {
        try {
          await runUpload(f);
        } catch (e) {
          errors.push({ file: f, code: e instanceof ApiError ? e.code : 'network' });
        }
      }
      return errors;
    },
    [runUpload],
  );

  const retryUpload = useCallback(
    async (fileId: string) => {
      const r = retryable.current.get(fileId);
      if (!r) return;
      try {
        await runUpload(r.file, r.info, r.done);
      } catch {
        /* state already shows the failure */
      }
    },
    [runUpload],
  );

  const remove = useCallback(
    async (item: Item) => {
      aborts.current.get(item.id)?.abort();
      await deleteItem(session, item).catch(() => undefined);
    },
    [session],
  );

  const download = useCallback(async (item: Item) => {
    const url = await fileLink(session, item.id);
    const a = document.createElement('a');
    a.href = url;
    a.download = item.file?.name ?? 'file';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }, [session]);

  const leave = useCallback(async () => {
    aborts.current.forEach((c) => c.abort());
    await leaveRoom(session).catch(() => undefined);
    clearSession(session.room.id);
  }, [session]);

  const sent = useMemo(() => items.filter((i) => i.senderId === meId), [items, meId]);
  const received = useMemo(() => items.filter((i) => i.senderId !== meId), [items, meId]);

  return { items, sent, received, participants, conn, closedReason, uploads, sendText, sendFiles, retryUpload, remove, download, leave };
}
