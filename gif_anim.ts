// Adaptive-palette GIF encoder (median cut + Floyd–Steinberg) with animation support.

export interface GifFrame {
  /** Palette indices, w*h */
  idx: Uint8Array;
  /** Delay in 1/100 s */
  delay: number;
}

/** Median-cut palette from RGB samples (flat r,g,b array). Returns 256*3 bytes. */
export function buildPalette(samples: Uint8Array, maxColors = 256): Uint8Array {
  const n = samples.length / 3;
  // histogram on 5-bit channels to keep it fast and bounded
  const hist = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const k = ((samples[i * 3] >> 3) << 10) | ((samples[i * 3 + 1] >> 3) << 5) | (samples[i * 3 + 2] >> 3);
    hist.set(k, (hist.get(k) ?? 0) + 1);
  }
  type Box = { keys: number[]; count: number };
  const keys = Array.from(hist.keys());
  const comp = (k: number, c: number) => (c === 0 ? (k >> 10) & 31 : c === 1 ? (k >> 5) & 31 : k & 31);
  let boxes: Box[] = [{ keys, count: n }];
  while (boxes.length < maxColors) {
    // pick the splittable box with the largest population
    let bi = -1;
    let best = 0;
    boxes.forEach((b, i) => {
      if (b.keys.length > 1 && b.count > best) {
        best = b.count;
        bi = i;
      }
    });
    if (bi < 0) break;
    const box = boxes[bi];
    let ch = 0;
    let rng = -1;
    for (let c = 0; c < 3; c++) {
      let lo = 31;
      let hi = 0;
      for (const k of box.keys) {
        const v = comp(k, c);
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi - lo > rng) {
        rng = hi - lo;
        ch = c;
      }
    }
    box.keys.sort((a, b) => comp(a, ch) - comp(b, ch));
    let acc = 0;
    let cut = 0;
    for (let i = 0; i < box.keys.length; i++) {
      acc += hist.get(box.keys[i])!;
      if (acc >= box.count / 2) {
        cut = i + 1;
        break;
      }
    }
    cut = Math.min(Math.max(cut, 1), box.keys.length - 1);
    const a = box.keys.slice(0, cut);
    const b = box.keys.slice(cut);
    const cnt = (arr: number[]) => arr.reduce((s, k) => s + hist.get(k)!, 0);
    boxes.splice(bi, 1, { keys: a, count: cnt(a) }, { keys: b, count: cnt(b) });
  }
  const pal = new Uint8Array(256 * 3);
  boxes = boxes.slice(0, 256);
  boxes.forEach((b, i) => {
    let r = 0;
    let g = 0;
    let bl = 0;
    for (const k of b.keys) {
      const w = hist.get(k)!;
      r += comp(k, 0) * w;
      g += comp(k, 1) * w;
      bl += comp(k, 2) * w;
    }
    const t = b.count || 1;
    pal[i * 3] = Math.min(255, Math.round(((r / t) * 255) / 31));
    pal[i * 3 + 1] = Math.min(255, Math.round(((g / t) * 255) / 31));
    pal[i * 3 + 2] = Math.min(255, Math.round(((bl / t) * 255) / 31));
  });
  return pal;
}

/** 15-bit RGB -> nearest palette index. */
export function buildLut(pal: Uint8Array): Uint8Array {
  const lut = new Uint8Array(32768);
  for (let k = 0; k < 32768; k++) {
    const r = ((k >> 10) & 31) * 8 + 4;
    const g = ((k >> 5) & 31) * 8 + 4;
    const b = (k & 31) * 8 + 4;
    let best = 0;
    let bd = 1e9;
    for (let i = 0; i < 256; i++) {
      const dr = pal[i * 3] - r;
      const dg = pal[i * 3 + 1] - g;
      const db = pal[i * 3 + 2] - b;
      const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    lut[k] = best;
  }
  return lut;
}

/** Map RGBA pixels (flattened on white) to palette indices with Floyd–Steinberg dithering. */
export function indexFrame(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, pal: Uint8Array, lut: Uint8Array, dither = true): Uint8Array {
  const buf = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) buf[i * 3 + c] = rgba[i * 4 + c] * a + 255 * (1 - a);
  }
  const idx = new Uint8Array(w * h);
  const cl = (n: number) => (n < 0 ? 0 : n > 255 ? 255 : n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 3;
      const r = cl(buf[p]);
      const g = cl(buf[p + 1]);
      const b = cl(buf[p + 2]);
      const k = lut[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)];
      idx[y * w + x] = k;
      if (!dither) continue;
      const er = r - pal[k * 3];
      const eg = g - pal[k * 3 + 1];
      const eb = b - pal[k * 3 + 2];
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
  return idx;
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

/** Encode one or many frames (loop = 0 → forever, only written for >1 frame). */
export function encodeGifFrames(frames: GifFrame[], w: number, h: number, pal: Uint8Array, loop = 0): Uint8Array {
  const bytes: number[] = [];
  const p16 = (n: number) => bytes.push(n & 255, (n >> 8) & 255);
  for (const ch of 'GIF89a') bytes.push(ch.charCodeAt(0));
  p16(w);
  p16(h);
  bytes.push(0xf7, 0, 0);
  for (let i = 0; i < 768; i++) bytes.push(pal[i]);
  if (frames.length > 1) {
    bytes.push(0x21, 0xff, 0x0b);
    for (const ch of 'NETSCAPE2.0') bytes.push(ch.charCodeAt(0));
    bytes.push(3, 1);
    p16(loop);
    bytes.push(0);
  }
  for (const f of frames) {
    bytes.push(0x21, 0xf9, 4, 0x04);
    p16(f.delay);
    bytes.push(0, 0);
    bytes.push(0x2c);
    p16(0);
    p16(0);
    p16(w);
    p16(h);
    bytes.push(0, 8);
    const data = lzw(f.idx, 8);
    for (let i = 0; i < data.length; i += 255) {
      const c = data.slice(i, i + 255);
      bytes.push(c.length, ...c);
    }
    bytes.push(0);
  }
  bytes.push(0x3b);
  return Uint8Array.from(bytes);
}

/** Convenience: one RGBA image -> GIF with an adaptive palette. */
export function encodeGifImage(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  const step = Math.max(1, Math.floor((w * h) / 60000));
  const samples: number[] = [];
  for (let i = 0; i < w * h; i += step) {
    const a = rgba[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) samples.push(Math.round(rgba[i * 4 + c] * a + 255 * (1 - a)));
  }
  const pal = buildPalette(Uint8Array.from(samples));
  const lut = buildLut(pal);
  return encodeGifFrames([{ idx: indexFrame(rgba, w, h, pal, lut), delay: 0 }], w, h, pal);
}
