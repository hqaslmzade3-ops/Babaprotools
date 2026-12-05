// TAR reader/writer (ustar + GNU long names) and gzip helpers.

export interface Entry {
  name: string;
  data: Uint8Array;
}

const dec = new TextDecoder();
const enc = new TextEncoder();
const cstr = (b: Uint8Array, o: number, n: number) => {
  let e = o;
  while (e < o + n && b[e] !== 0) e++;
  return dec.decode(b.subarray(o, e));
};

function octal(b: Uint8Array, o: number, n: number): number {
  if (b[o] & 0x80) {
    let v = 0;
    for (let i = 1; i < n; i++) v = v * 256 + b[o + i];
    return v;
  }
  return parseInt(cstr(b, o, n).trim() || '0', 8);
}

export function isTar(b: Uint8Array): boolean {
  return b.length >= 512 && cstr(b, 257, 5) === 'ustar';
}

export function readTar(b: Uint8Array): Entry[] {
  const out: Entry[] = [];
  let off = 0;
  let longName: string | null = null;
  while (off + 512 <= b.length) {
    if (b.subarray(off, off + 512).every((x) => x === 0)) break;
    let name = cstr(b, off, 100);
    if (cstr(b, off + 257, 5) === 'ustar') {
      const prefix = cstr(b, off + 345, 155);
      if (prefix) name = `${prefix}/${name}`;
    }
    const size = octal(b, off + 124, 12);
    const type = String.fromCharCode(b[off + 156] || 48);
    const start = off + 512;
    const data = b.subarray(start, start + size);
    off = start + Math.ceil(size / 512) * 512;
    if (type === 'L') {
      longName = cstr(data, 0, data.length);
      continue;
    }
    if (type === 'x') {
      const m = dec.decode(data).match(/\d+ path=([^\n]*)\n/);
      if (m) longName = m[1];
      continue;
    }
    if (type === '0' || type === '\0') {
      out.push({ name: longName ?? name, data });
    }
    longName = null;
  }
  return out;
}

function header(name: string, size: number, type: string): Uint8Array {
  const h = new Uint8Array(512);
  const put = (o: number, s: string) => h.set(enc.encode(s), o);
  put(0, name);
  put(100, '0000644\0');
  put(108, '0000000\0');
  put(116, '0000000\0');
  put(124, size.toString(8).padStart(11, '0') + '\0');
  put(136, Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + '\0');
  put(148, '        ');
  put(156, type);
  put(257, 'ustar\0');
  put(263, '00');
  let sum = 0;
  for (const x of h) sum += x;
  put(148, sum.toString(8).padStart(6, '0') + '\0 ');
  return h;
}

export function writeTar(entries: Entry[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const pad = (n: number) => new Uint8Array((512 - (n % 512)) % 512);
  for (const e of entries) {
    const nameBytes = enc.encode(e.name);
    if (nameBytes.length > 99) {
      const long = new Uint8Array(nameBytes.length + 1);
      long.set(nameBytes);
      parts.push(header('././@LongLink', long.length, 'L'), long, pad(long.length));
    }
    parts.push(header(e.name.length > 99 ? e.name.slice(0, 99) : e.name, e.data.length, '0'), e.data, pad(e.data.length));
  }
  parts.push(new Uint8Array(1024));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

async function pipe(data: Uint8Array, ts: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const s = new Blob([data as BlobPart]).stream().pipeThrough(ts as unknown as TransformStream<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(s).arrayBuffer());
}

export const gzip = (d: Uint8Array) => pipe(d, new CompressionStream('gzip'));
export const gunzip = (d: Uint8Array) => pipe(d, new DecompressionStream('gzip'));
