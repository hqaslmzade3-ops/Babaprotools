// ZIP writer with DEFLATE (CompressionStream) — valid archives built entirely in the browser.

export interface ZipEntry {
  name: string;
  blob: Blob;
  /** Force STORE (no compression), e.g. the ODT/EPUB `mimetype` entry. */
  store?: boolean;
}

const SKIP_COMPRESS = /\.(png|jpe?g|webp|gif|mp3|mp4|m4a|webm|flac|zip|gz|tgz|pdf|docx|xlsx|pptx|odt|ods|odp|epub|woff2?)$/i;

let _table: Uint32Array | null = null;
function crcTable(): Uint32Array {
  if (_table) return _table;
  _table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    _table[n] = c >>> 0;
  }
  return _table;
}

export function crc32(data: Uint8Array): number {
  const table = crcTable();
  let crc = -1;
  for (let i = 0; i < data.length; i++) crc = (crc >>> 8) ^ table[(crc ^ data[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

/** "a.png", "a.png" -> "a.png", "a (2).png" so no entry silently overwrites another. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const key = n.toLowerCase();
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    if (!count) return n;
    const dot = n.lastIndexOf('.');
    return dot > 0 ? `${n.slice(0, dot)} (${count + 1})${n.slice(dot)}` : `${n} (${count + 1})`;
  });
}

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function dosDateTime(d = new Date()): [number, number] {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return [time, date];
}

export async function createZip(entries: ZipEntry[], opts: { dedupe?: boolean } = {}): Promise<Blob> {
  const names = opts.dedupe ? uniqueNames(entries.map((e) => e.name)) : entries.map((e) => e.name);
  const parts: BlobPart[] = [];
  const central: BlobPart[] = [];
  const enc = new TextEncoder();
  const [time, date] = dosDateTime();
  let offset = 0;
  let centralSize = 0;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const raw = new Uint8Array(await entry.blob.arrayBuffer());
    const crc = crc32(raw);
    let data = raw;
    let method = 0;
    if (!entry.store && raw.length > 64 && !SKIP_COMPRESS.test(names[i])) {
      const packed = await deflateRaw(raw);
      if (packed.length < raw.length) {
        data = packed;
        method = 8;
      }
    }
    const name = enc.encode(names[i]);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, method, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, raw.length, true);
    local.setUint16(26, name.length, true);
    parts.push(local.buffer, name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, method, true);
    c.setUint16(12, time, true);
    c.setUint16(14, date, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, raw.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(c.buffer, name);
    centralSize += 46 + name.length;
    offset += 30 + name.length + data.length;
    if (offset > 0xf0000000) throw new Error('zip_too_large');
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}
