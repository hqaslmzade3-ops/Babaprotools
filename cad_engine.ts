// DWG / DXF -> SVG with LibreDWG (WebAssembly, loaded on demand).
import { loadWasm } from './wasm_util';

type Lib = import('@mlightcad/libredwg-web').LibreDwg;
let libPromise: Promise<Lib> | null = null;

async function getLib(): Promise<Lib> {
  const { LibreDwg, createModule } = await import('@mlightcad/libredwg-web');
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  let wasmBinary: ArrayBuffer;
  try {
    wasmBinary = await loadWasm(`${base}wasm/libredwg-web.wasm`);
  } catch {
    throw new Error('wasm_load_failed');
  }
  return LibreDwg.createByWasmInstance(await createModule({ wasmBinary }));
}

export async function cadToSvg(bytes: Uint8Array, kind: 'dwg' | 'dxf'): Promise<string> {
  const { Dwg_File_Type } = await import('@mlightcad/libredwg-web');
  libPromise ??= getLib();
  let lib: Lib;
  try {
    lib = await libPromise;
  } catch (e) {
    libPromise = null;
    throw e;
  }
  let dwg: unknown;
  try {
    dwg = lib.dwg_read_data(bytes.slice().buffer as ArrayBuffer, kind === 'dwg' ? Dwg_File_Type.DWG : Dwg_File_Type.DXF);
    if (!dwg) throw new Error('cad_invalid');
    const db = lib.convert(dwg as never);
    const svg = lib.dwg_to_svg(db);
    if (!svg || !svg.includes('<svg')) throw new Error('cad_invalid');
    return svg;
  } catch {
    libPromise = null; // start from a clean WebAssembly instance next time
    throw new Error('cad_invalid');
  } finally {
    try {
      if (dwg) lib.dwg_free(dwg as never);
    } catch {
      /* ignore */
    }
  }
}
