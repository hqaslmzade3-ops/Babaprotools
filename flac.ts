// Lossless FLAC encoder (16-bit, fixed predictors 0-4, Rice coding, mid/side stereo).

class BitWriter {
  bytes: number[] = [];
  private cur = 0;
  private n = 0;
  write(value: number, bits: number) {
    while (bits > 0) {
      const take = Math.min(bits, 8 - this.n);
      const part = Math.floor(value / 2 ** (bits - take)) & ((1 << take) - 1);
      this.cur = (this.cur << take) | part;
      this.n += take;
      bits -= take;
      if (this.n === 8) {
        this.bytes.push(this.cur);
        this.cur = 0;
        this.n = 0;
      }
    }
  }
  signed(value: number, bits: number) {
    this.write(value < 0 ? value + 2 ** bits : value, bits);
  }
  unary0(q: number) {
    for (let i = 0; i < q; i++) this.write(0, 1);
    this.write(1, 1);
  }
  align() {
    if (this.n) this.write(0, 8 - this.n);
  }
}

const crc8Table = (() => {
  const t = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
    t[i] = c;
  }
  return t;
})();
const crc16Table = (() => {
  const t = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 8;
    for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x8005) & 0xffff : (c << 1) & 0xffff;
    t[i] = c;
  }
  return t;
})();
const crc8 = (b: number[]) => b.reduce((c, x) => crc8Table[c ^ x], 0);
const crc16 = (b: number[]) => b.reduce((c, x) => ((c << 8) & 0xffff) ^ crc16Table[(c >> 8) ^ x], 0);

function residual(x: Int32Array, order: number): Int32Array {
  const n = x.length;
  const r = new Int32Array(n - order);
  for (let i = order; i < n; i++) {
    let p = 0;
    if (order === 1) p = x[i - 1];
    else if (order === 2) p = 2 * x[i - 1] - x[i - 2];
    else if (order === 3) p = 3 * x[i - 1] - 3 * x[i - 2] + x[i - 3];
    else if (order === 4) p = 4 * x[i - 1] - 6 * x[i - 2] + 4 * x[i - 3] - x[i - 4];
    r[i - order] = x[i] - p;
  }
  return r;
}

function riceParam(r: Int32Array): number {
  if (!r.length) return 0;
  let sum = 0;
  for (let i = 0; i < r.length; i++) sum += Math.abs(r[i]);
  const mean = sum / r.length;
  let k = 0;
  while (k < 14 && 2 ** (k + 1) <= mean) k++;
  return k;
}

function riceBits(r: Int32Array, k: number): number {
  let bits = 0;
  for (let i = 0; i < r.length; i++) {
    const u = r[i] >= 0 ? r[i] * 2 : -r[i] * 2 - 1;
    bits += Math.floor(u / 2 ** k) + 1 + k;
  }
  return bits;
}

interface Plan {
  order: number;
  res: Int32Array;
  k: number;
  bits: number;
}

function plan(x: Int32Array, bps: number): Plan {
  let best: Plan | null = null;
  const maxOrder = Math.min(4, x.length - 1);
  for (let order = 0; order <= maxOrder; order++) {
    const res = residual(x, order);
    const k = riceParam(res);
    const bits = order * bps + 6 + riceBits(res, k);
    if (!best || bits < best.bits) best = { order, res, k, bits };
  }
  return best!;
}

function writeSubframe(w: BitWriter, x: Int32Array, bps: number) {
  const p = plan(x, bps);
  const verbatimBits = x.length * bps;
  if (p.bits >= verbatimBits || x.length < 6) {
    w.write(0, 1);
    w.write(1, 6);
    w.write(0, 1);
    for (let i = 0; i < x.length; i++) w.signed(x[i], bps);
    return;
  }
  w.write(0, 1);
  w.write(8 + p.order, 6);
  w.write(0, 1);
  for (let i = 0; i < p.order; i++) w.signed(x[i], bps);
  w.write(0, 2);
  w.write(0, 4);
  w.write(p.k, 4);
  for (let i = 0; i < p.res.length; i++) {
    const u = p.res[i] >= 0 ? p.res[i] * 2 : -p.res[i] * 2 - 1;
    w.unary0(Math.floor(u / 2 ** p.k));
    if (p.k) w.write(u % 2 ** p.k, p.k);
  }
}

function utf8Number(n: number): number[] {
  if (n < 0x80) return [n];
  const out: number[] = [];
  let bytes = n < 0x800 ? 2 : n < 0x10000 ? 3 : n < 0x200000 ? 4 : 5;
  const lead = [0, 0, 0xc0, 0xe0, 0xf0, 0xf8][bytes];
  for (let i = bytes - 1; i > 0; i--) {
    out.unshift(0x80 | (n & 0x3f));
    n = Math.floor(n / 64);
  }
  out.unshift(lead | n);
  bytes = out.length;
  return out;
}

const BLOCK = 4096;

/** channels: 1 or 2 arrays of float samples in [-1, 1]. */
export function encodeFlac(channels: Float32Array[], sampleRate: number): Uint8Array {
  const nCh = Math.min(2, channels.length);
  const total = channels[0].length;
  const pcm: Int32Array[] = [];
  for (let c = 0; c < nCh; c++) {
    const a = new Int32Array(total);
    for (let i = 0; i < total; i++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      a[i] = Math.round(s < 0 ? s * 0x8000 : s * 0x7fff);
    }
    pcm.push(a);
  }
  const out: number[] = [0x66, 0x4c, 0x61, 0x43];
  const info = new BitWriter();
  info.write(1, 1);
  info.write(0, 7);
  info.write(34, 24);
  info.write(BLOCK, 16);
  info.write(BLOCK, 16);
  info.write(0, 24);
  info.write(0, 24);
  info.write(sampleRate, 20);
  info.write(nCh - 1, 3);
  info.write(15, 5);
  info.write(Math.floor(total / 2 ** 32), 4);
  info.write(total >>> 0, 32);
  for (let i = 0; i < 16; i++) info.write(0, 8);
  out.push(...info.bytes);
  let frame = 0;
  for (let start = 0; start < total; start += BLOCK, frame++) {
    const len = Math.min(BLOCK, total - start);
    const blk = pcm.map((a) => a.subarray(start, start + len));
    let mode = 0;
    let chans: { x: Int32Array; bps: number }[] = blk.map((x) => ({ x, bps: 16 }));
    if (nCh === 2) {
      const mid = new Int32Array(len);
      const side = new Int32Array(len);
      for (let i = 0; i < len; i++) {
        mid[i] = (blk[0][i] + blk[1][i]) >> 1;
        side[i] = blk[0][i] - blk[1][i];
      }
      const indep = plan(blk[0], 16).bits + plan(blk[1], 16).bits;
      const ms = plan(mid, 16).bits + plan(side, 17).bits;
      if (ms < indep) {
        mode = 10;
        chans = [
          { x: mid, bps: 16 },
          { x: side, bps: 17 },
        ];
      } else mode = 1;
    }
    const hw = new BitWriter();
    hw.write(0xfff8 >> 2, 14);
    hw.write(0, 1);
    hw.write(0, 1);
    hw.write(len === BLOCK ? 12 : 7, 4);
    hw.write(0, 4);
    hw.write(nCh === 2 ? mode : 0, 4);
    hw.write(4, 3);
    hw.write(0, 1);
    for (const b of utf8Number(frame)) hw.write(b, 8);
    if (len !== BLOCK) hw.write(len - 1, 16);
    const head = hw.bytes.slice();
    head.push(crc8(head));
    const w = new BitWriter();
    for (const c of chans) writeSubframe(w, c.x, c.bps);
    w.align();
    const body = head.concat(w.bytes);
    body.push(...[crc16(body) >> 8, crc16(body) & 255]);
    for (const b of body) out.push(b);
  }
  return Uint8Array.from(out);
}
