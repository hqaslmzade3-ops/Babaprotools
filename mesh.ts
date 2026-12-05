// OBJ / STL / PLY mesh conversion (triangle geometry).

export interface Mesh {
  pos: number[];
  tri: number[];
}

const round = (n: number) => Number(n.toPrecision(7));

export function parseObj(text: string): Mesh {
  const pos: number[] = [];
  const tri: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (l.startsWith('v ')) {
      const p = l.split(/\s+/);
      pos.push(Number(p[1]), Number(p[2]), Number(p[3]));
    } else if (l.startsWith('f ')) {
      const ids = l
        .split(/\s+/)
        .slice(1)
        .map((t) => {
          const i = parseInt(t.split('/')[0], 10);
          return i < 0 ? pos.length / 3 + i : i - 1;
        });
      for (let k = 1; k < ids.length - 1; k++) tri.push(ids[0], ids[k], ids[k + 1]);
    }
  }
  return check({ pos, tri });
}

function check(m: Mesh): Mesh {
  const n = m.pos.length / 3;
  if (!m.tri.length || m.tri.some((i) => !(i >= 0 && i < n))) throw new Error('mesh_invalid');
  return m;
}

class Welder {
  pos: number[] = [];
  private map = new Map<string, number>();
  add(x: number, y: number, z: number): number {
    const k = `${x},${y},${z}`;
    let i = this.map.get(k);
    if (i === undefined) {
      i = this.pos.length / 3;
      this.map.set(k, i);
      this.pos.push(x, y, z);
    }
    return i;
  }
}

export function parseStl(ab: ArrayBuffer): Mesh {
  const v = new DataView(ab);
  const n = ab.byteLength >= 84 ? v.getUint32(80, true) : 0;
  const w = new Welder();
  const tri: number[] = [];
  if (ab.byteLength >= 84 && 84 + n * 50 === ab.byteLength) {
    for (let t = 0; t < n; t++) {
      const o = 84 + t * 50 + 12;
      for (let k = 0; k < 3; k++) {
        tri.push(w.add(v.getFloat32(o + k * 12, true), v.getFloat32(o + k * 12 + 4, true), v.getFloat32(o + k * 12 + 8, true)));
      }
    }
  } else {
    const text = new TextDecoder().decode(ab);
    const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) tri.push(w.add(Number(m[1]), Number(m[2]), Number(m[3])));
    if (tri.length % 3) throw new Error('mesh_invalid');
  }
  return check({ pos: w.pos, tri });
}

const SIZES: Record<string, number> = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };

interface Prop {
  name: string;
  type: string;
  list?: string;
}

export function parsePly(ab: ArrayBuffer): Mesh {
  const bytes = new Uint8Array(ab);
  const headEnd = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 8192))).indexOf('end_header');
  if (headEnd < 0) throw new Error('mesh_invalid');
  let dataStart = headEnd + 10;
  if (bytes[dataStart] === 13) dataStart++;
  if (bytes[dataStart] === 10) dataStart++;
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, headEnd)).split(/\r?\n/);
  let format = 'ascii';
  const els: { name: string; count: number; props: Prop[] }[] = [];
  for (const line of head) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'format') format = p[1];
    else if (p[0] === 'element') els.push({ name: p[1], count: Number(p[2]), props: [] });
    else if (p[0] === 'property' && els.length) {
      if (p[1] === 'list') els[els.length - 1].props.push({ name: p[4], type: p[3], list: p[2] });
      else els[els.length - 1].props.push({ name: p[2], type: p[1] });
    }
  }
  const little = format !== 'binary_big_endian';
  const view = new DataView(ab);
  let pos = dataStart;
  let tokens: string[] = [];
  let ti = 0;
  if (format === 'ascii') tokens = new TextDecoder().decode(bytes.subarray(dataStart)).split(/\s+/).filter(Boolean);
  const read = (type: string): number => {
    if (format === 'ascii') return Number(tokens[ti++]);
    const s = SIZES[type];
    if (!s) throw new Error('mesh_invalid');
    let val: number;
    switch (type) {
      case 'char': case 'int8': val = view.getInt8(pos); break;
      case 'uchar': case 'uint8': val = view.getUint8(pos); break;
      case 'short': case 'int16': val = view.getInt16(pos, little); break;
      case 'ushort': case 'uint16': val = view.getUint16(pos, little); break;
      case 'int': case 'int32': val = view.getInt32(pos, little); break;
      case 'uint': case 'uint32': val = view.getUint32(pos, little); break;
      case 'float': case 'float32': val = view.getFloat32(pos, little); break;
      default: val = view.getFloat64(pos, little);
    }
    pos += s;
    return val;
  };
  const out: Mesh = { pos: [], tri: [] };
  for (const el of els) {
    for (let i = 0; i < el.count; i++) {
      const row: Record<string, number[]> = {};
      for (const p of el.props) {
        if (p.list) {
          const n = read(p.list);
          const items: number[] = [];
          for (let k = 0; k < n; k++) items.push(read(p.type));
          row[p.name] = items;
        } else row[p.name] = [read(p.type)];
      }
      if (el.name === 'vertex') out.pos.push(row.x?.[0] ?? 0, row.y?.[0] ?? 0, row.z?.[0] ?? 0);
      else if (el.name === 'face') {
        const ids = row.vertex_indices ?? row.vertex_index ?? [];
        for (let k = 1; k < ids.length - 1; k++) out.tri.push(ids[0], ids[k], ids[k + 1]);
      }
    }
  }
  return check(out);
}

export function toObj(m: Mesh): string {
  const lines = ['# Converted by BaBaPro Tools'];
  for (let i = 0; i < m.pos.length; i += 3) lines.push(`v ${round(m.pos[i])} ${round(m.pos[i + 1])} ${round(m.pos[i + 2])}`);
  for (let i = 0; i < m.tri.length; i += 3) lines.push(`f ${m.tri[i] + 1} ${m.tri[i + 1] + 1} ${m.tri[i + 2] + 1}`);
  return lines.join('\n') + '\n';
}

export function toStl(m: Mesh): Uint8Array {
  const n = m.tri.length / 3;
  const out = new Uint8Array(84 + n * 50);
  const v = new DataView(out.buffer);
  out.set(new TextEncoder().encode('Binary STL by BaBaPro Tools'));
  v.setUint32(80, n, true);
  for (let t = 0; t < n; t++) {
    const a = m.tri[t * 3] * 3;
    const b = m.tri[t * 3 + 1] * 3;
    const c = m.tri[t * 3 + 2] * 3;
    const u = [m.pos[b] - m.pos[a], m.pos[b + 1] - m.pos[a + 1], m.pos[b + 2] - m.pos[a + 2]];
    const w = [m.pos[c] - m.pos[a], m.pos[c + 1] - m.pos[a + 1], m.pos[c + 2] - m.pos[a + 2]];
    const nr = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(nr[0], nr[1], nr[2]) || 1;
    const o = 84 + t * 50;
    nr.forEach((x, i) => v.setFloat32(o + i * 4, x / len, true));
    [a, b, c].forEach((p, k) => {
      for (let j = 0; j < 3; j++) v.setFloat32(o + 12 + k * 12 + j * 4, m.pos[p + j], true);
    });
  }
  return out;
}

export function toPly(m: Mesh): Uint8Array {
  const nv = m.pos.length / 3;
  const nf = m.tri.length / 3;
  const head = new TextEncoder().encode(
    `ply\nformat binary_little_endian 1.0\ncomment BaBaPro Tools\nelement vertex ${nv}\nproperty float x\nproperty float y\nproperty float z\nelement face ${nf}\nproperty list uchar int vertex_indices\nend_header\n`,
  );
  const out = new Uint8Array(head.length + nv * 12 + nf * 13);
  out.set(head);
  const v = new DataView(out.buffer);
  let o = head.length;
  for (let i = 0; i < m.pos.length; i++, o += 4) v.setFloat32(o, m.pos[i], true);
  for (let t = 0; t < nf; t++) {
    v.setUint8(o++, 3);
    for (let k = 0; k < 3; k++, o += 4) v.setInt32(o, m.tri[t * 3 + k], true);
  }
  return out;
}
