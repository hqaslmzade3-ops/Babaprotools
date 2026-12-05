// Remembers the display name and the per-room identity so a page refresh keeps you in the room.
import type { Session } from './api';

const NAME_KEY = 'bpt.name';
const sessionKey = (roomId: string) => `bpt.room.${roomId}`;

function guessDeviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'Android Phone' : 'Android Tablet';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Mac/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'Linux PC';
  return 'My Device';
}

export function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) || guessDeviceName();
  } catch {
    return guessDeviceName();
  }
}
export function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* private mode */
  }
}
export function loadSession(roomId: string): Session | null {
  try {
    const raw = localStorage.getItem(sessionKey(roomId));
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}
export function storeSession(s: Session): void {
  try {
    localStorage.setItem(sessionKey(s.room.id), JSON.stringify(s));
  } catch {
    /* private mode */
  }
}
export function clearSession(roomId: string): void {
  try {
    localStorage.removeItem(sessionKey(roomId));
  } catch {
    /* ignore */
  }
}

/** Accepts a share link, a 24-char room id or a 6-digit code. */
export function parseTarget(input: string): { code?: string; roomId?: string } | null {
  const s = input.trim();
  const digits = s.replace(/\s/g, '');
  if (/^\d{6}$/.test(digits)) return { code: digits };
  const m = s.match(/\/transfer\/(?:join|room)\/([A-Za-z0-9]{16,64})/);
  if (m) return { roomId: m[1] };
  if (/^[0-9a-f]{24}$/i.test(s)) return { roomId: s.toLowerCase() };
  return null;
}

export function inviteLink(roomId: string): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}#/transfer/join/${roomId}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${u[i]}`;
}
