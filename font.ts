// TTF/OTF <-> WOFF (zlib per table via CompressionStream).

async function zlib(data: Uint8Array, mode: 'compress' | 'decompress'): Promise<Uint8Array> {
  const ts = mode === 'compress' ? new CompressionStream('deflate') : new DecompressionStream('deflate');
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ts);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const pad4 = (n: number) => (n + 3) & ~3;
const tagOf = (v: DataView, o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

export function fontFlavor(buf: ArrayBuffer): 'ttf' | 'otf' | null {
  const v = new DataView(buf);
  if (buf.byteLength < 12) return null;
  const sig = v.getUint32(0, false);
  const flavor = sig === 0x774f4646 ? v.getUint32(4, false) : sig;
  if (flavor === 0x00010000 || flavor === 0x74727565) return 'ttf';
  if (flavor === 0x4f54544f) return 'otf';
  return null;
}

export async function sfntToWoff(buf: ArrayBuffer): Promise<Uint8Array> {
  const v = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const flavor = v.getUint32(0, false);
  const n = v.getUint16(4, false);
  const tables: { tag: string; sum: number; orig: number; data: Uint8Array; len: number }[] = [];
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16;
    const off = v.getUint32(o + 8, false);
    const len = v.getUint32(o + 12, false);
    const raw = bytes.subarray(off, off + len);
    const comp = await zlib(raw, 'compress');
    const use = comp.length < len ? comp : raw;
    tables.push({ tag: tagOf(v, o), sum: v.getUint32(o + 4, false), orig: len, data: use, len: use.length });
  }
  tables.sort((a, b) => (a.tag < b.tag ? -1 : 1));
  let off = 44 + n * 20;
  const offsets = tables.map((t) => {
    const o = off;
    off += pad4(t.len);
    return o;
  });
  const out = new Uint8Array(off);
  const w = new DataView(out.buffer);
  w.setUint32(0, 0x774f4646, false);
  w.setUint32(4, flavor, false);
  w.setUint32(8, off, false);
  w.setUint16(12, n, false);
  w.setUint32(16, 12 + n * 16 + tables.reduce((s, t) => s + pad4(t.orig), 0), false);
  w.setUint16(20, 1, false);
  tables.forEach((t, i) => {
    const o = 44 + i * 20;
    for (let k = 0; k < 4; k++) out[o + k] = t.tag.charCodeAt(k);
    w.setUint32(o + 4, offsets[i], false);
    w.setUint32(o + 8, t.len, false);
    w.setUint32(o + 12, t.orig, false);
    w.setUint32(o + 16, t.sum, false);
    out.set(t.data, offsets[i]);
  });
  return out;
}

export async function woffToSfnt(buf: ArrayBuffer): Promise<Uint8Array> {
  const v = new DataView(buf);
  const bytes = new Uint8Array(buf);
  if (buf.byteLength < 44 || v.getUint32(0, false) !== 0x774f4646) throw new Error('font_invalid');
  const flavor = v.getUint32(4, false);
  const n = v.getUint16(12, false);
  const tables: { tag: string; sum: number; data: Uint8Array }[] = [];
  for (let i = 0; i < n; i++) {
    const o = 44 + i * 20;
    const off = v.getUint32(o + 4, false);
    const comp = v.getUint32(o + 8, false);
    const orig = v.getUint32(o + 12, false);
    const raw = bytes.subarray(off, off + comp);
    tables.push({ tag: tagOf(v, o), sum: v.getUint32(o + 16, false), data: comp < orig ? await zlib(raw, 'decompress') : raw });
  }
  tables.sort((a, b) => (a.tag < b.tag ? -1 : 1));
  let off = 12 + n * 16;
  const offsets = tables.map((t) => {
    const o = off;
    off += pad4(t.data.length);
    return o;
  });
  const out = new Uint8Array(off);
  const w = new DataView(out.buffer);
  w.setUint32(0, flavor, false);
  w.setUint16(4, n, false);
  const log = Math.floor(Math.log2(n));
  w.setUint16(6, 16 * 2 ** log, false);
  w.setUint16(8, log, false);
  w.setUint16(10, n * 16 - 16 * 2 ** log, false);
  tables.forEach((t, i) => {
    const o = 12 + i * 16;
    for (let k = 0; k < 4; k++) out[o + k] = t.tag.charCodeAt(k);
    w.setUint32(o + 4, t.sum, false);
    w.setUint32(o + 8, offsets[i], false);
    w.setUint32(o + 12, t.data.length, false);
    out.set(t.data, offsets[i]);
  });
  return out;
}

// ---------------------------------------------------------------- EOT (uncompressed, version 0x00020001)
function findTable(b: Uint8Array, tag: string): Uint8Array | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = v.getUint16(4, false);
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16;
    if (tagOf(v, o) === tag) return b.subarray(v.getUint32(o + 8, false), v.getUint32(o + 8, false) + v.getUint32(o + 12, false));
  }
  return null;
}

function fontName(b: Uint8Array, id: number): string {
  const t = findTable(b, 'name');
  if (!t) return '';
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const count = v.getUint16(2, false);
  const base = v.getUint16(4, false);
  let fallback = '';
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 12;
    if (v.getUint16(o + 6, false) !== id) continue;
    const len = v.getUint16(o + 8, false);
    const off = base + v.getUint16(o + 10, false);
    const raw = t.subarray(off, off + len);
    if (v.getUint16(o, false) === 3 || v.getUint16(o, false) === 0) return new TextDecoder('utf-16be').decode(raw);
    fallback = new TextDecoder('latin1').decode(raw);
  }
  return fallback;
}

export function sfntToEot(sfnt: Uint8Array): Uint8Array {
  const os2 = findTable(sfnt, 'OS/2');
  const head = findTable(sfnt, 'head');
  const ov = os2 ? new DataView(os2.buffer, os2.byteOffset, os2.byteLength) : null;
  const strs = [1, 2, 5, 4].map((id) => {
    const s = fontName(sfnt, id);
    const u = new Uint8Array(s.length * 2);
    for (let i = 0; i < s.length; i++) new DataView(u.buffer).setUint16(i * 2, s.charCodeAt(i), true);
    return u;
  });
  const size = 82 + 2 + strs.reduce((n, u) => n + 4 + u.length, 0) + 2 + sfnt.length;
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  v.setUint32(0, size, true);
  v.setUint32(4, sfnt.length, true);
  v.setUint32(8, 0x00020001, true);
  if (os2 && ov && os2.length >= 42) out.set(os2.subarray(32, 42), 16);
  out[26] = 1;
  out[27] = ov && os2!.length > 62 && ov.getUint16(62, false) & 1 ? 1 : 0;
  v.setUint32(28, ov ? ov.getUint16(4, false) : 400, true);
  v.setUint16(32, ov ? ov.getUint16(8, false) : 0, true);
  v.setUint16(34, 0x504c, true);
  if (ov && os2!.length >= 58) for (let i = 0; i < 4; i++) v.setUint32(36 + i * 4, ov.getUint32(42 + i * 4, false), true);
  if (ov && os2!.length >= 86) for (let i = 0; i < 2; i++) v.setUint32(52 + i * 4, ov.getUint32(78 + i * 4, false), true);
  if (head && head.length >= 12) v.setUint32(60, new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(8, false), true);
  let o = 80;
  v.setUint16(o, 0, true);
  o += 2;
  strs.forEach((u, i) => {
    v.setUint16(o, u.length, true);
    out.set(u, o + 2);
    o += 2 + u.length;
    v.setUint16(o, 0, true);
    o += 2;
    if (i === 3) o -= 0;
  });
  v.setUint16(o, 0, true);
  o += 2;
  out.set(sfnt, o);
  v.setUint32(4, sfnt.length, true);
  return out.subarray(0, o + sfnt.length);
}

export function eotToSfnt(buf: ArrayBuffer): Uint8Array {
  const v = new DataView(buf);
  if (buf.byteLength < 82 || v.getUint16(34, true) !== 0x504c) throw new Error('font_invalid');
  const fontSize = v.getUint32(4, true);
  const flags = v.getUint32(12, true);
  if (flags & 0x4) throw new Error('font_unsupported');
  const data = new Uint8Array(buf, buf.byteLength - fontSize, fontSize).slice();
  if (flags & 0x10000000) for (let i = 0; i < data.length; i++) data[i] ^= 0x50;
  return data;
}
