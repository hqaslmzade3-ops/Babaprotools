// Image loading: browser decoders, SVG (via <img>), and pure-JS decoders for TGA / PNM / TIFF.
import { getExt } from './converter';

export interface LoadedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

const MAX_SIDE = 16384;
const MAX_PIXELS = 200_000_000;

interface Raster {
  w: number;
  h: number;
  rgba: Uint8ClampedArray;
}

// ---------------------------------------------------------------- TGA
function decodeTga(b: Uint8Array): Raster {
  const idLen = b[0];
  const type = b[2];
  const w = b[12] | (b[13] << 8);
  const h = b[14] | (b[15] << 8);
  const bpp = b[16];
  const desc = b[17];
  const px = bpp >> 3;
  if (![2, 3, 10, 11].includes(type) || ![8, 24, 32].includes(bpp) || !w || !h) throw new Error('image_unsupported');
  const rle = type >= 9;
  const out = new Uint8ClampedArray(w * h * 4);
  let p = 18 + idLen + (b[1] ? (b[5] | (b[6] << 8)) * (b[7] >> 3) : 0);
  const put = (i: number, o: number) => {
    if (px === 1) out[i] = out[i + 1] = out[i + 2] = b[o];
    else {
      out[i] = b[o + 2];
      out[i + 1] = b[o + 1];
      out[i + 2] = b[o];
    }
    out[i + 3] = px === 4 ? b[o + 3] : 255;
  };
  let i = 0;
  const total = w * h;
  while (i < total && p < b.length) {
    if (rle) {
      const hd = b[p++];
      const n = (hd & 0x7f) + 1;
      if (hd & 0x80) {
        for (let k = 0; k < n && i < total; k++) put((i++) * 4, p);
        p += px;
      } else {
        for (let k = 0; k < n && i < total; k++, p += px) put((i++) * 4, p);
      }
    } else {
      put(i++ * 4, p);
      p += px;
    }
  }
  if (!(desc & 0x20)) {
    const row = w * 4;
    const tmp = new Uint8ClampedArray(row);
    for (let y = 0; y < h >> 1; y++) {
      const a = y * row;
      const c = (h - 1 - y) * row;
      tmp.set(out.subarray(a, a + row));
      out.copyWithin(a, c, c + row);
      out.set(tmp, c);
    }
  }
  if (desc & 0x10) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w >> 1; x++) {
        const a = (y * w + x) * 4;
        const c = (y * w + (w - 1 - x)) * 4;
        for (let k = 0; k < 4; k++) [out[a + k], out[c + k]] = [out[c + k], out[a + k]];
      }
    }
  }
  return { w, h, rgba: out };
}

// ---------------------------------------------------------------- PNM (PBM / PGM / PPM)
function decodePnm(b: Uint8Array): Raster {
  let p = 2;
  const kind = b[1] - 48;
  const token = (): number => {
    while (p < b.length && (b[p] <= 32 || b[p] === 35)) {
      if (b[p] === 35) while (p < b.length && b[p] !== 10) p++;
      else p++;
    }
    let s = '';
    while (p < b.length && b[p] > 32) s += String.fromCharCode(b[p++]);
    return Number(s);
  };
  if (b[0] !== 80 || kind < 1 || kind > 6) throw new Error('image_unsupported');
  const w = token();
  const h = token();
  const max = kind === 1 || kind === 4 ? 1 : token();
  if (!w || !h || !max) throw new Error('image_unsupported');
  const out = new Uint8ClampedArray(w * h * 4);
  const ascii = kind <= 3;
  if (!ascii) p++;
  const sample = (): number => {
    if (ascii) return token();
    if (max > 255) {
      const v = (b[p] << 8) | b[p + 1];
      p += 2;
      return v;
    }
    return b[p++];
  };
  const scale = (v: number) => (max === 255 ? v : Math.round((v * 255) / max));
  if (kind === 4) {
    const rowBytes = (w + 7) >> 3;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const bit = (b[p + y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1;
        const i = (y * w + x) * 4;
        out[i] = out[i + 1] = out[i + 2] = bit ? 0 : 255;
        out[i + 3] = 255;
      }
    }
    return { w, h, rgba: out };
  }
  for (let i = 0; i < w * h; i++) {
    if (kind === 1) {
      out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = token() ? 0 : 255;
    } else if (kind === 2 || kind === 5) {
      out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = scale(sample());
    } else {
      out[i * 4] = scale(sample());
      out[i * 4 + 1] = scale(sample());
      out[i * 4 + 2] = scale(sample());
    }
    out[i * 4 + 3] = 255;
  }
  return { w, h, rgba: out };
}

// ---------------------------------------------------------------- TIFF (baseline, chunky, strips)
function lzwDecode(data: Uint8Array, expected: number): Uint8Array {
  const out = new Uint8Array(expected);
  let o = 0;
  const prefix = new Int32Array(4096);
  const suffix = new Uint8Array(4096);
  const length = new Int32Array(4096);
  for (let i = 0; i < 256; i++) {
    suffix[i] = i;
    length[i] = 1;
    prefix[i] = -1;
  }
  let size = 9;
  let next = 258;
  let prev = -1;
  let buf = 0;
  let cnt = 0;
  let pos = 0;
  const emit = (code: number): number => {
    const len = length[code];
    let c = code;
    for (let k = len - 1; k >= 0; k--) {
      if (o + k < expected) out[o + k] = suffix[c];
      c = prefix[c];
    }
    const first = out[o];
    o += len;
    return first;
  };
  while (o < expected) {
    while (cnt < size && pos < data.length) {
      buf = ((buf << 8) | data[pos++]) >>> 0;
      cnt += 8;
    }
    if (cnt < size) break;
    const code = (buf >>> (cnt - size)) & ((1 << size) - 1);
    cnt -= size;
    buf &= (1 << cnt) - 1;
    if (code === 257) break;
    if (code === 256) {
      size = 9;
      next = 258;
      prev = -1;
      continue;
    }
    if (prev === -1) {
      emit(code);
      prev = code;
      continue;
    }
    let first: number;
    if (code < next) first = emit(code);
    else {
      const start = o;
      emit(prev);
      first = out[start];
      if (o < expected) out[o++] = first;
    }
    if (next < 4096) {
      prefix[next] = prev;
      suffix[next] = first;
      length[next] = length[prev] + 1;
      next++;
      if (next + 1 >= 1 << size && size < 12) size++;
    }
    prev = code;
  }
  return out;
}

function packBits(data: Uint8Array, expected: number): Uint8Array {
  const out = new Uint8Array(expected);
  let i = 0;
  let o = 0;
  while (i < data.length && o < expected) {
    const n = (data[i++] << 24) >> 24;
    if (n >= 0) {
      for (let k = 0; k <= n && o < expected; k++) out[o++] = data[i++];
    } else if (n !== -128) {
      const v = data[i++];
      for (let k = 0; k < 1 - n && o < expected; k++) out[o++] = v;
    }
  }
  return out;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

async function decodeTiff(b: Uint8Array): Promise<Raster> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const le = b[0] === 0x49;
  if (!((b[0] === 0x49 && b[1] === 0x49) || (b[0] === 0x4d && b[1] === 0x4d))) throw new Error('image_unsupported');
  const ifd = v.getUint32(4, le);
  const n = v.getUint16(ifd, le);
  const tags = new Map<number, number[]>();
  const sizes = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    const tag = v.getUint16(e, le);
    const type = v.getUint16(e + 2, le);
    const count = v.getUint32(e + 4, le);
    const sz = sizes[type] ?? 1;
    const off = sz * count <= 4 ? e + 8 : v.getUint32(e + 8, le);
    const vals: number[] = [];
    for (let k = 0; k < Math.min(count, 1 << 20); k++) {
      const q = off + k * sz;
      vals.push(sz === 1 ? v.getUint8(q) : sz === 2 ? v.getUint16(q, le) : v.getUint32(q, le));
    }
    tags.set(tag, vals);
  }
  const g = (t: number, d = 0) => tags.get(t)?.[0] ?? d;
  const w = g(256);
  const h = g(257);
  const bits = g(258, 1);
  const comp = g(259, 1);
  const photo = g(262, 1);
  const spp = g(277, 1);
  const rps = g(278, h);
  const pred = g(317, 1);
  const offs = tags.get(273);
  const counts = tags.get(279);
  const planar = g(284, 1);
  if (!w || !h || !offs || tags.has(322) || planar !== 1 || ![8, 16, 1].includes(bits) || (bits === 1 && spp !== 1)) throw new Error('image_unsupported');
  const bytesPerPx = (bits / 8) * spp;
  const rowBytes = bits === 1 ? (w + 7) >> 3 : w * bytesPerPx;
  const raw = new Uint8Array(rowBytes * h);
  let ro = 0;
  for (let s = 0; s < offs.length; s++) {
    const rows = Math.min(rps, h - s * rps);
    if (rows <= 0) break;
    const chunk = b.subarray(offs[s], offs[s] + (counts?.[s] ?? b.length - offs[s]));
    const want = rows * rowBytes;
    let data: Uint8Array;
    if (comp === 1) data = chunk;
    else if (comp === 5) data = lzwDecode(chunk, want);
    else if (comp === 32773) data = packBits(chunk, want);
    else if (comp === 8 || comp === 32946) data = await inflate(chunk);
    else throw new Error('image_unsupported');
    if (pred === 2 && bits === 8) {
      for (let r = 0; r < rows; r++) for (let x = spp; x < rowBytes; x++) data[r * rowBytes + x] += data[r * rowBytes + x - spp];
    }
    raw.set(data.subarray(0, want), ro);
    ro += want;
  }
  const out = new Uint8ClampedArray(w * h * 4);
  const cmap = tags.get(320);
  const sample = (idx: number) => (bits === 16 ? raw[idx * 2 + (le ? 1 : 0)] : raw[idx]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (bits === 1) {
        const bit = (raw[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1;
        const val = (photo === 0 ? bit === 0 : bit === 1) ? 255 : 0;
        out[i] = out[i + 1] = out[i + 2] = val;
        out[i + 3] = 255;
        continue;
      }
      const base = (y * w + x) * spp;
      if (photo === 3 && cmap) {
        const k = sample(base);
        const sz = cmap.length / 3;
        out[i] = cmap[k] >> 8;
        out[i + 1] = cmap[sz + k] >> 8;
        out[i + 2] = cmap[2 * sz + k] >> 8;
        out[i + 3] = 255;
      } else if (spp >= 3) {
        out[i] = sample(base);
        out[i + 1] = sample(base + 1);
        out[i + 2] = sample(base + 2);
        out[i + 3] = spp >= 4 ? sample(base + 3) : 255;
      } else {
        const gray = photo === 0 ? 255 - sample(base) : sample(base);
        out[i] = out[i + 1] = out[i + 2] = gray;
        out[i + 3] = spp === 2 ? sample(base + 1) : 255;
      }
    }
  }
  return { w, h, rgba: out };
}

// ---------------------------------------------------------------- SVG
async function loadSvg(file: File): Promise<LoadedImage> {
  return loadSvgText(await file.text(), true);
}

async function loadSvgText(text: string, whiteBg = false): Promise<LoadedImage> {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || doc.getElementsByTagName('parsererror').length || root.tagName.toLowerCase() !== 'svg') throw new Error('image_decode_failed');
  const num = (a: string | null) => (a && /^[\d.]+(px)?$/.test(a.trim()) ? parseFloat(a) : NaN);
  let w = num(root.getAttribute('width'));
  let h = num(root.getAttribute('height'));
  const vb = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  if ((!(w > 0) || !(h > 0)) && vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
    const ratio = vb[2] / vb[3];
    if (w > 0) h = w / ratio;
    else if (h > 0) w = h * ratio;
    else {
      w = vb[2];
      h = vb[3];
    }
  }
  if (!(w > 0) || !(h > 0)) {
    w = 512;
    h = 512;
  }
  if (!root.getAttribute('viewBox')) root.setAttribute('viewBox', `0 0 ${w} ${h}`);
  // tiny icons are rendered at 1024 px; huge drawings (CAD maps) are capped at 4096 px
  const big = Math.max(w, h);
  const k = big < 1024 ? 1024 / big : big > 4096 ? 4096 / big : 1;
  root.setAttribute('width', String(Math.round(w * k)));
  root.setAttribute('height', String(Math.round(h * k)));
  void whiteBg;
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml;charset=utf-8' }));
  const img = new Image();
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error('image_decode_failed'));
    img.src = url;
  });
  return { source: img, width: Math.round(w * k), height: Math.round(h * k), close: () => URL.revokeObjectURL(url) };
}

async function loadViaImg(file: File): Promise<LoadedImage> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  try {
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('image_decode_failed'));
      img.src = url;
    });
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}

export const RASTER_INPUTS = new Set(['tga', 'ppm', 'pgm', 'pbm', 'pnm', 'tiff', 'tif']);

/** CAD drawings are drawn on a white sheet so black linework stays readable. */
function cadSheet(svg: string): string {
  return svg.replace(/(<svg\b[^>]*>)/i, '$1<rect x="-1e9" y="-1e9" width="2e9" height="2e9" fill="#ffffff"/>');
}

export async function loadImage(file: File): Promise<LoadedImage> {
  const ext = getExt(file.name);
  let img: LoadedImage;
  if (RASTER_INPUTS.has(ext)) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const r = ext === 'tga' ? decodeTga(bytes) : ext === 'tiff' || ext === 'tif' ? await decodeTiff(bytes) : decodePnm(bytes);
    const bmp = await createImageBitmap(new ImageData(r.rgba, r.w, r.h));
    img = { source: bmp, width: r.w, height: r.h, close: () => bmp.close() };
  } else if (ext === 'heic' || ext === 'heif') {
    const canvas = await (await import('./heic_engine')).decodeHeic(file);
    img = { source: canvas, width: canvas.width, height: canvas.height, close: () => undefined };
  } else if (ext === 'psd') {
    const canvas = await (await import('./psd_engine')).decodePsd(file);
    img = { source: canvas, width: canvas.width, height: canvas.height, close: () => undefined };
  } else if (ext === 'dwg' || ext === 'dxf') {
    const svg = await (await import('./cad_engine')).cadToSvg(new Uint8Array(await file.arrayBuffer()), ext);
    img = await loadSvgText(cadSheet(svg));
  } else if (ext === 'svg') img = await loadSvg(file);
  else {
    try {
      const bmp = await createImageBitmap(file);
      img = { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      img = await loadViaImg(file);
    }
  }
  if (img.width > MAX_SIDE || img.height > MAX_SIDE || img.width * img.height > MAX_PIXELS) {
    img.close();
    throw new Error('image_too_large');
  }
  return img;
}
