// glTF / GLB <-> triangle meshes (positions + indices, node transforms applied).
import type { Mesh } from './mesh';

interface Gltf {
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: { mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  meshes?: { primitives: { attributes: Record<string, number>; indices?: number; mode?: number }[] }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteStride?: number }[];
  buffers?: { uri?: string }[];
}

type Mat = number[];
const I: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function mul(a: Mat, b: Mat): Mat {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

function local(n: NonNullable<Gltf['nodes']>[number]): Mat {
  if (n.matrix?.length === 16) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale ?? [1, 1, 1];
  const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

export function splitGlb(ab: ArrayBuffer): { json: Gltf; bin: Uint8Array | null } {
  const v = new DataView(ab);
  if (ab.byteLength < 20 || v.getUint32(0, true) !== 0x46546c67) throw new Error('glb_invalid');
  let json: Gltf | null = null;
  let bin: Uint8Array | null = null;
  for (let o = 12; o + 8 <= ab.byteLength; ) {
    const len = v.getUint32(o, true);
    const type = v.getUint32(o + 4, true);
    const body = new Uint8Array(ab, o + 8, len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === 0x004e4942 && !bin) bin = body;
    o += 8 + len;
  }
  if (!json) throw new Error('glb_invalid');
  return { json, bin };
}

export function buffersOf(json: Gltf, glbBin: Uint8Array | null): Uint8Array[] {
  return (json.buffers ?? []).map((b, i) => {
    if (b.uri === undefined) {
      if (i === 0 && glbBin) return glbBin;
      throw new Error('gltf_external_buffers');
    }
    const m = b.uri.match(/^data:[^;,]*;base64,(.*)$/s);
    if (!m) throw new Error('gltf_external_buffers');
    const bin = atob(m[1]);
    const out = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
    return out;
  });
}

const SIZE: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COMPS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

export function meshFromGltf(json: Gltf, bins: Uint8Array[]): Mesh {
  const read = (idx: number): number[] => {
    const a = json.accessors?.[idx];
    if (!a || a.bufferView === undefined) throw new Error('glb_invalid');
    const bv = json.bufferViews?.[a.bufferView];
    const bin = bv && bins[bv.buffer];
    if (!bv || !bin) throw new Error('glb_invalid');
    const comps = COMPS[a.type] ?? 1;
    const sz = SIZE[a.componentType];
    const stride = bv.byteStride || sz * comps;
    const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out: number[] = [];
    for (let i = 0; i < a.count; i++) {
      for (let c = 0; c < comps; c++) {
        const o = base + i * stride + c * sz;
        let x: number;
        switch (a.componentType) {
          case 5120: x = view.getInt8(o); if (a.normalized) x = Math.max(x / 127, -1); break;
          case 5121: x = view.getUint8(o); if (a.normalized) x /= 255; break;
          case 5122: x = view.getInt16(o, true); if (a.normalized) x = Math.max(x / 32767, -1); break;
          case 5123: x = view.getUint16(o, true); if (a.normalized) x /= 65535; break;
          case 5125: x = view.getUint32(o, true); break;
          default: x = view.getFloat32(o, true);
        }
        out.push(x);
      }
    }
    return out;
  };
  const mesh: Mesh = { pos: [], tri: [] };
  const addMesh = (mi: number, m: Mat) => {
    for (const prim of json.meshes?.[mi]?.primitives ?? []) {
      const mode = prim.mode ?? 4;
      if (![4, 5, 6].includes(mode) || prim.attributes.POSITION === undefined) continue;
      const p = read(prim.attributes.POSITION);
      const n = p.length / 3;
      const base = mesh.pos.length / 3;
      for (let i = 0; i < n; i++) {
        const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
        mesh.pos.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
      }
      const ids = prim.indices !== undefined ? read(prim.indices) : Array.from({ length: n }, (_, i) => i);
      if (mode === 4) for (let i = 0; i + 2 < ids.length; i += 3) mesh.tri.push(base + ids[i], base + ids[i + 1], base + ids[i + 2]);
      else if (mode === 5) {
        for (let i = 0; i + 2 < ids.length; i++) {
          if (i % 2) mesh.tri.push(base + ids[i + 1], base + ids[i], base + ids[i + 2]);
          else mesh.tri.push(base + ids[i], base + ids[i + 1], base + ids[i + 2]);
        }
      }
      else for (let i = 1; i + 1 < ids.length; i++) mesh.tri.push(base + ids[0], base + ids[i], base + ids[i + 1]);
    }
  };
  const visit = (ni: number, parent: Mat, depth: number) => {
    const node = json.nodes?.[ni];
    if (!node || depth > 64) return;
    const m = mul(parent, local(node));
    if (node.mesh !== undefined) addMesh(node.mesh, m);
    node.children?.forEach((c) => visit(c, m, depth + 1));
  };
  if (json.nodes?.length) {
    const roots = json.scenes?.[json.scene ?? 0]?.nodes ?? json.nodes.map((_, i) => i).filter((i) => !json.nodes!.some((n) => n.children?.includes(i)));
    roots.forEach((r) => visit(r, I, 0));
  } else (json.meshes ?? []).forEach((_, i) => addMesh(i, I));
  if (!mesh.tri.length) throw new Error('mesh_invalid');
  return mesh;
}

export function meshToGlb(m: Mesh): Uint8Array {
  const nv = m.pos.length / 3;
  const small = nv < 65536;
  const posBytes = nv * 12;
  const idxBytes = m.tri.length * (small ? 2 : 4);
  const idxPadded = (idxBytes + 3) & ~3;
  const bin = new Uint8Array(posBytes + idxPadded);
  const bv = new DataView(bin.buffer);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.pos.length; i++) {
    bv.setFloat32(i * 4, m.pos[i], true);
    min[i % 3] = Math.min(min[i % 3], m.pos[i]);
    max[i % 3] = Math.max(max[i % 3], m.pos[i]);
  }
  m.tri.forEach((t, i) => (small ? bv.setUint16(posBytes + i * 2, t, true) : bv.setUint32(posBytes + i * 4, t, true)));
  const json = {
    asset: { version: '2.0', generator: 'BaBaPro Tools' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes, target: 34962 },
      { buffer: 0, byteOffset: posBytes, byteLength: idxBytes, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: nv, type: 'VEC3', min, max },
      { bufferView: 1, componentType: small ? 5123 : 5125, count: m.tri.length, type: 'SCALAR' },
    ],
  };
  let jb = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - (jb.length % 4)) % 4;
  if (pad) {
    const t = new Uint8Array(jb.length + pad).fill(0x20);
    t.set(jb);
    jb = t;
  }
  const out = new Uint8Array(12 + 8 + jb.length + 8 + bin.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true);
  v.setUint32(4, 2, true);
  v.setUint32(8, out.length, true);
  v.setUint32(12, jb.length, true);
  v.setUint32(16, 0x4e4f534a, true);
  out.set(jb, 20);
  const o = 20 + jb.length;
  v.setUint32(o, bin.length, true);
  v.setUint32(o + 4, 0x004e4942, true);
  out.set(bin, o + 8);
  return out;
}
