// 7z / RAR / BZ2 / XZ reading and 7z writing with 7-Zip compiled to WebAssembly (loaded on demand).
import { loadWasm } from './wasm_util';
import type { Entry } from './archive';

interface SevenZipFS {
  mkdir(p: string): void;
  writeFile(p: string, d: Uint8Array): void;
  readFile(p: string): Uint8Array;
  readdir(p: string): string[];
  stat(p: string): { mode: number };
  isDir(m: number): boolean;
  chdir(p: string): void;
}
interface SevenZipModule {
  FS: SevenZipFS;
  callMain(args: string[]): void;
}

async function instance(): Promise<SevenZipModule> {
  const { default: factory } = await import('7z-wasm');
  const { default: wasmUrl } = await import('7z-wasm/7zz.wasm?url');
  let wasmBinary: ArrayBuffer;
  try {
    wasmBinary = await loadWasm(wasmUrl);
  } catch {
    throw new Error('wasm_load_failed');
  }
  return factory({ wasmBinary, print: () => undefined, printErr: () => undefined }) as Promise<SevenZipModule>;
}

function run(sz: SevenZipModule, args: string[]): void {
  try {
    sz.callMain(args);
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status !== undefined && status !== 0) throw new Error('invalid_zip');
    if (status === undefined && !(e instanceof Error && /exit|ExitStatus/i.test(e.name + e.message))) throw new Error('invalid_zip');
  }
}

function walk(sz: SevenZipModule, dir: string, base: string, out: Entry[]): void {
  for (const name of sz.FS.readdir(dir)) {
    if (name === '.' || name === '..') continue;
    const path = `${dir}/${name}`;
    if (sz.FS.isDir(sz.FS.stat(path).mode)) walk(sz, path, base, out);
    else out.push({ name: path.slice(base.length + 1), data: sz.FS.readFile(path) });
  }
}

export async function extractWith7z(bytes: Uint8Array, ext: string): Promise<Entry[]> {
  const sz = await instance();
  sz.FS.mkdir('/in');
  sz.FS.mkdir('/out');
  sz.FS.writeFile(`/in/archive.${ext}`, bytes);
  run(sz, ['x', `/in/archive.${ext}`, '-o/out', '-y', '-aoa']);
  const out: Entry[] = [];
  walk(sz, '/out', '/out', out);
  if (!out.length) throw new Error('invalid_zip');
  return out;
}

export async function create7z(entries: Entry[]): Promise<Uint8Array> {
  const sz = await instance();
  sz.FS.mkdir('/src');
  const made = new Set<string>();
  for (const e of entries) {
    const parts = e.name.split('/').filter(Boolean);
    let cur = '/src';
    for (let i = 0; i < parts.length - 1; i++) {
      cur += `/${parts[i]}`;
      if (!made.has(cur)) {
        sz.FS.mkdir(cur);
        made.add(cur);
      }
    }
    sz.FS.writeFile(`/src/${parts.join('/')}`, e.data);
  }
  sz.FS.mkdir('/out');
  sz.FS.chdir('/src');
  run(sz, ['a', '/out/archive.7z', '.', '-mx=5', '-y']);
  return sz.FS.readFile('/out/archive.7z');
}
