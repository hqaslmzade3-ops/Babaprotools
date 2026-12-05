// Pure (DOM-free) binary encoders used by the v2 converters.

const te = new TextEncoder();

/** 24-bit BMP. RGBA input is flattened onto white. */
export function encodeBmp(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  const rowSize = (w * 3 + 3) & ~3;
  const dataSize = rowSize * h;
  const out = new Uint8Array(54 + dataSize);
  const v = new DataView(out.buffer);
  out[0] = 0x42;
  out[1] = 0x4d;
  v.setUint32(2, out.length, true);
  v.setUint32(10, 54, true);
  v.setUint32(14, 40, true);
  v.setInt32(18, w, true);
  v.setInt32(22, h, true);
  v.setUint16(26, 1, true);
  v.setUint16(28, 24, true);
  v.setUint32(34, dataSize, true);
  v.setInt32(38, 2835, true);
  v.setInt32(42, 2835, true);
  for (let y = 0; y < h; y++) {
    let o = 54 + (h - 1 - y) * rowSize;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = rgba[i + 3] / 255;
      out[o++] = Math.round(rgba[i + 2] * a + 255 * (1 - a));
      out[o++] = Math.round(rgba[i + 1] * a + 255 * (1 - a));
      out[o++] = Math.round(rgba[i] * a + 255 * (1 - a));
    }
  }
  return out;
}

function lzw(indices: Uint8Array, minCode: number): number[] {
  const clear = 1 << minCode;
  const eoi = clear + 1;
  const out: number[] = [];
  let size = minCode + 1;
  let next = eoi + 1;
  let cur = 0;
  let bits = 0;
  let dict = new Map<number, number>();
  const emit = (code: number) => {
    cur |= code << bits;
    bits += size;
    while (bits >= 8) {
      out.push(cur & 255);
      cur >>>= 8;
      bits -= 8;
    }
  };
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const hit = dict.get(key);
    if (hit !== undefined) {
      prefix = hit;
      continue;
    }
    emit(prefix);
    if (next === 4096) {
      emit(clear);
      dict = new Map();
      next = eoi + 1;
      size = minCode + 1;
    } else {
      if (next >= 1 << size) size++;
      dict.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix);
  if (next >= 1 << size && size < 12) size++;
  emit(eoi);
  if (bits > 0) out.push(cur & 255);
  return out;
}

/** Single-frame GIF89a with a fixed 332 palette and Floyd–Steinberg dithering. */
export function encodeGif(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  const buf = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) buf[i * 3 + c] = rgba[i * 4 + c] * a + 255 * (1 - a);
  }
  const idx = new Uint8Array(w * h);
  const clamp = (n: number) => (n < 0 ? 0 : n > 255 ? 255 : n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 3;
      const r = clamp(buf[p]);
      const g = clamp(buf[p + 1]);
      const b = clamp(buf[p + 2]);
      const r3 = Math.round((r / 255) * 7);
      const g3 = Math.round((g / 255) * 7);
      const b2 = Math.round((b / 255) * 3);
      idx[y * w + x] = (r3 << 5) | (g3 << 2) | b2;
      const er = r - (r3 * 255) / 7;
      const eg = g - (g3 * 255) / 7;
      const eb = b - (b2 * 255) / 3;
      const spread = (dx: number, dy: number, f: number) => {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= w || ny >= h) return;
        const q = (ny * w + nx) * 3;
        buf[q] += er * f;
        buf[q + 1] += eg * f;
        buf[q + 2] += eb * f;
      };
      spread(1, 0, 7 / 16);
      spread(-1, 1, 3 / 16);
      spread(0, 1, 5 / 16);
      spread(1, 1, 1 / 16);
    }
  }
  const bytes: number[] = [];
  const push16 = (n: number) => bytes.push(n & 255, (n >> 8) & 255);
  for (const ch of 'GIF89a') bytes.push(ch.charCodeAt(0));
  push16(w);
  push16(h);
  bytes.push(0xf7, 0, 0);
  for (let i = 0; i < 256; i++) {
    bytes.push(
      Math.round(((i >> 5) * 255) / 7),
      Math.round((((i >> 2) & 7) * 255) / 7),
      Math.round(((i & 3) * 255) / 3),
    );
  }
  bytes.push(0x2c);
  push16(0);
  push16(0);
  push16(w);
  push16(h);
  bytes.push(0, 8);
  const data = lzw(idx, 8);
  for (let i = 0; i < data.length; i += 255) {
    const chunk = data.slice(i, i + 255);
    bytes.push(chunk.length, ...chunk);
  }
  bytes.push(0, 0x3b);
  return Uint8Array.from(bytes);
}

export interface PdfJpegPage {
  jpeg: Uint8Array;
  w: number;
  h: number;
  wPt: number;
  hPt: number;
}

/** PDF made of full-page JPEG images (any Unicode text renders correctly). */
export function buildPdf(pages: PdfJpegPage[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const add = (c: Uint8Array | string) => {
    const u = typeof c === 'string' ? te.encode(c) : c;
    chunks.push(u);
    len += u.length;
  };
  const obj = (n: number, body: string) => {
    offsets[n] = len;
    add(`${n} 0 obj\n${body}\nendobj\n`);
  };
  add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  pages.forEach((p, i) => {
    const pageN = 3 + i * 3;
    const contN = pageN + 1;
    const imgN = pageN + 2;
    const W = p.wPt.toFixed(2);
    const H = p.hPt.toFixed(2);
    obj(
      pageN,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${imgN} 0 R >> >> /Contents ${contN} 0 R >>`,
    );
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    obj(contN, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    offsets[imgN] = len;
    add(
      `${imgN} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
    );
    add(p.jpeg);
    add('\nendstream\nendobj\n');
  });
  const total = 3 + pages.length * 3;
  const xref = len;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let n = 1; n < total; n++) x += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  x += `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  add(x);
  const out = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

/** 16-bit big-endian AIFF. */
export function encodeAiff(channels: Float32Array[], sampleRate: number): Uint8Array {
  const nCh = channels.length;
  const frames = channels[0].length;
  const dataLen = frames * nCh * 2;
  const out = new Uint8Array(54 + dataLen);
  const v = new DataView(out.buffer);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i);
  };
  str(0, 'FORM');
  v.setUint32(4, 46 + dataLen, false);
  str(8, 'AIFF');
  str(12, 'COMM');
  v.setUint32(16, 18, false);
  v.setUint16(20, nCh, false);
  v.setUint32(22, frames, false);
  v.setUint16(26, 16, false);
  const e = Math.floor(Math.log2(sampleRate));
  v.setUint16(28, 16383 + e, false);
  v.setBigUint64(30, BigInt(Math.round(sampleRate)) << BigInt(63 - e), false);
  str(38, 'SSND');
  v.setUint32(42, 8 + dataLen, false);
  let off = 54;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < nCh; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, false);
      off += 2;
    }
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** GLB -> glTF JSON with the binary chunk embedded as a data URI. */
export function glbToGltf(ab: ArrayBuffer): string {
  const v = new DataView(ab);
  if (ab.byteLength < 20 || v.getUint32(0, true) !== 0x46546c67) throw new Error('glb_invalid');
  let off = 12;
  let json: Record<string, unknown> | null = null;
  let bin: Uint8Array | null = null;
  while (off + 8 <= ab.byteLength) {
    const len = v.getUint32(off, true);
    const type = v.getUint32(off + 4, true);
    const body = new Uint8Array(ab, off + 8, len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === 0x004e4942 && !bin) bin = body;
    off += 8 + len;
  }
  if (!json) throw new Error('glb_invalid');
  if (bin) {
    const buffers = (json.buffers as Record<string, unknown>[] | undefined) ?? [{}];
    buffers[0] = { ...buffers[0], byteLength: bin.length, uri: 'data:application/octet-stream;base64,' + toBase64(bin) };
    json.buffers = buffers;
  }
  return JSON.stringify(json, null, 2);
}

/** glTF (embedded buffers) -> GLB. */
export function gltfToGlb(text: string): Uint8Array {
  const json = JSON.parse(text) as {
    buffers?: { uri?: string; byteLength: number }[];
    bufferViews?: { buffer: number; byteOffset?: number }[];
  };
  const parts: Uint8Array[] = [];
  const bases: number[] = [];
  let total = 0;
  for (const b of json.buffers ?? []) {
    const m = b.uri?.match(/^data:[^;,]*;base64,(.*)$/s);
    if (!m) throw new Error('gltf_external_buffers');
    const bytes = fromBase64(m[1]);
    bases.push(total);
    parts.push(bytes);
    total += (bytes.length + 3) & ~3;
  }
  if (json.buffers?.length) {
    json.bufferViews?.forEach((bv) => {
      bv.byteOffset = (bv.byteOffset ?? 0) + bases[bv.buffer];
      bv.buffer = 0;
    });
    json.buffers = [{ byteLength: total }];
  }
  const bin = new Uint8Array(total);
  parts.forEach((p, i) => bin.set(p, bases[i]));
  let jb = te.encode(JSON.stringify(json));
  const jPad = (4 - (jb.length % 4)) % 4;
  if (jPad) {
    const t = new Uint8Array(jb.length + jPad).fill(0x20);
    t.set(jb);
    jb = t;
  }
  const size = 12 + 8 + jb.length + (total ? 8 + total : 0);
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true);
  v.setUint32(4, 2, true);
  v.setUint32(8, size, true);
  v.setUint32(12, jb.length, true);
  v.setUint32(16, 0x4e4f534a, true);
  out.set(jb, 20);
  if (total) {
    const o = 20 + jb.length;
    v.setUint32(o, total, true);
    v.setUint32(o + 4, 0x004e4942, true);
    out.set(bin, o + 8);
  }
  return out;
}

/** Uncompressed baseline TIFF, RGBA (alpha kept as unassociated extra sample). */
export function encodeTiff(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  const entries = 11;
  const ifdOff = 8;
  const ifdLen = 2 + entries * 12 + 4;
  const bpsOff = ifdOff + ifdLen;
  const dataOff = bpsOff + 8;
  const size = dataOff + w * h * 4;
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  out[0] = 0x49;
  out[1] = 0x49;
  v.setUint16(2, 42, true);
  v.setUint32(4, ifdOff, true);
  v.setUint16(ifdOff, entries, true);
  let p = ifdOff + 2;
  const tag = (id: number, type: number, count: number, value: number) => {
    v.setUint16(p, id, true);
    v.setUint16(p + 2, type, true);
    v.setUint32(p + 4, count, true);
    if (type === 3 && count === 1) v.setUint16(p + 8, value, true);
    else v.setUint32(p + 8, value, true);
    p += 12;
  };
  tag(256, 4, 1, w);
  tag(257, 4, 1, h);
  tag(258, 3, 4, bpsOff);
  tag(259, 3, 1, 1);
  tag(262, 3, 1, 2);
  tag(273, 4, 1, dataOff);
  tag(277, 3, 1, 4);
  tag(278, 4, 1, h);
  tag(279, 4, 1, w * h * 4);
  tag(284, 3, 1, 1);
  tag(338, 3, 1, 2);
  v.setUint32(p, 0, true);
  for (let i = 0; i < 4; i++) v.setUint16(bpsOff + i * 2, 8, true);
  out.set(rgba, dataOff);
  return out;
}

/** Uncompressed 32-bit TGA (top-left origin). */
export function encodeTga(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(18 + w * h * 4);
  out[2] = 2;
  out[12] = w & 255;
  out[13] = w >> 8;
  out[14] = h & 255;
  out[15] = h >> 8;
  out[16] = 32;
  out[17] = 0x28;
  for (let i = 0; i < w * h; i++) {
    out[18 + i * 4] = rgba[i * 4 + 2];
    out[19 + i * 4] = rgba[i * 4 + 1];
    out[20 + i * 4] = rgba[i * 4];
    out[21 + i * 4] = rgba[i * 4 + 3];
  }
  return out;
}

/** Binary PPM (P6), alpha flattened on white. */
export function encodePpm(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  const head = te.encode(`P6\n${w} ${h}\n255\n`);
  const out = new Uint8Array(head.length + w * h * 3);
  out.set(head);
  let o = head.length;
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) out[o++] = Math.round(rgba[i * 4 + c] * a + 255 * (1 - a));
  }
  return out;
}

/** ICO container from PNG-encoded square images (sizes ≤ 256). */
export function buildIco(images: { size: number; png: Uint8Array }[]): Uint8Array {
  const n = images.length;
  let total = 6 + n * 16;
  for (const im of images) total += im.png.length;
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint16(2, 1, true);
  v.setUint16(4, n, true);
  let off = 6 + n * 16;
  images.forEach((im, i) => {
    const e = 6 + i * 16;
    out[e] = im.size >= 256 ? 0 : im.size;
    out[e + 1] = im.size >= 256 ? 0 : im.size;
    v.setUint16(e + 4, 1, true);
    v.setUint16(e + 6, 32, true);
    v.setUint32(e + 8, im.png.length, true);
    v.setUint32(e + 12, off, true);
    out.set(im.png, off);
    off += im.png.length;
  });
  return out;
}

/** ICNS container from PNG-encoded square images. */
export function buildIcns(images: { type: string; png: Uint8Array }[]): Uint8Array {
  let total = 8;
  for (const im of images) total += 8 + im.png.length;
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  out.set(te.encode('icns'));
  v.setUint32(4, total, false);
  let o = 8;
  for (const im of images) {
    out.set(te.encode(im.type), o);
    v.setUint32(o + 4, 8 + im.png.length, false);
    out.set(im.png, o + 8);
    o += 8 + im.png.length;
  }
  return out;
}

/** 16-bit big-endian Sun AU. */
export function encodeAu(channels: Float32Array[], sampleRate: number): Uint8Array {
  const n = channels.length;
  const frames = channels[0].length;
  const out = new Uint8Array(24 + frames * n * 2);
  const v = new DataView(out.buffer);
  out.set(te.encode('.snd'));
  v.setUint32(4, 24, false);
  v.setUint32(8, frames * n * 2, false);
  v.setUint32(12, 3, false);
  v.setUint32(16, sampleRate, false);
  v.setUint32(20, n, false);
  let o = 24;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < n; c++, o += 2) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, false);
    }
  }
  return out;
}
