// Engines that don't fit in the image / audio / media / text cores:
// PDF in & out, documents (DOCX/ODT/RTF/EPUB/FB2/PPTX/ODP), tables, fonts, GIS, meshes, archives.
import { buildPdf, glbToGltf, gltfToGlb } from './encoders';
import type { PdfJpegPage } from './encoders';
import { blocksToHtml, blocksToText, htmlToBlocks, textToBlocks } from './blocks';
import type { Block } from './blocks';
import { blocksToDocx, blocksToOdt, blocksToRtf, odtToHtml } from './office';
import { blocksToEpub, epubToHtml, fb2ToHtml, odpToHtml, pptxToHtml, rtfToHtml } from './ebook';
import { readOds, readXlsx, toSql, writeOds, writeXlsx } from './sheet';
import { eotToSfnt, fontFlavor, sfntToEot, sfntToWoff, woffToSfnt } from './font';
import { parseObj, parsePly, parseStl, toObj, toPly, toStl } from './mesh';
import type { Mesh } from './mesh';
import { buffersOf, meshFromGltf, meshToGlb, splitGlb } from './gltf_mesh';
import { csvToFeatures, featuresToCsvRows, parseGeoJson, parseGpx, parseKml, toGeoJson, toGpx, toKml } from './gis';
import type { Feature } from './gis';
import { readZip, utf8 } from './zipread';
import { createZip, uniqueNames } from './zip';
import { gunzip, gzip, isTar, readTar, writeTar } from './archive';
import type { Entry } from './archive';
import { getExt, safeName, stripExt } from './converter';
import type { BlobMeta } from './converter';
import { escapeHtml, htmlToMd, htmlToPlain, mdToHtml, parseCsv, parseData, readText, serializeData, toCsv, wrapHtml } from './text_engine';
import { encodeCanvas, toBytes } from './image_engine';

type Progress = ((p: number) => void) | undefined;

// ---------------------------------------------------------------- documents
export interface Doc {
  blocks: Block[];
  html: string | null;
  title: string;
}

export async function loadDoc(file: File, onProgress?: Progress): Promise<Doc> {
  const from = getExt(file.name);
  const title = stripExt(file.name);
  const fromHtml = (html: string, t = title): Doc => ({ blocks: htmlToBlocks(html), html, title: t });
  switch (from) {
    case 'docx': {
      const m = await import('./docx_reader');
      return fromHtml((await m.readDocx(await file.arrayBuffer())).html);
    }
    case 'odt': return fromHtml(await odtToHtml(await file.arrayBuffer()));
    case 'rtf': return fromHtml(rtfToHtml(await readText(file)));
    case 'epub': {
      const r = await epubToHtml(await file.arrayBuffer());
      return fromHtml(r.html, r.title || title);
    }
    case 'fb2': {
      const r = fb2ToHtml(await readText(file));
      return fromHtml(r.html, r.title || title);
    }
    case 'pptx': return fromHtml(await pptxToHtml(await file.arrayBuffer()));
    case 'odp': return fromHtml(await odpToHtml(await file.arrayBuffer()));
    case 'md': return fromHtml(mdToHtml(await readText(file)));
    case 'html':
    case 'htm': return fromHtml(await readText(file));
    case 'pdf': {
      const { openPdf, pdfBlocks } = await import('./pdf_engine');
      const doc = await openPdf(file);
      const blocks = await pdfBlocks(doc, onProgress);
      return { blocks, html: blocksToHtml(blocks), title };
    }
    default: return { blocks: textToBlocks(await readText(file)), html: null, title };
  }
}

const PW = 1240;
const PH = 1754;
const MARGIN = 120;

async function renderPageCanvases(blocks: Block[], onProgress?: Progress): Promise<HTMLCanvasElement[]> {
  const pages: HTMLCanvasElement[] = [];
  let canvas = document.createElement('canvas');
  let ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas_unavailable');
  let y = MARGIN;
  const fresh = () => {
    canvas = document.createElement('canvas');
    canvas.width = PW;
    canvas.height = PH;
    ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PW, PH);
    ctx.fillStyle = '#111827';
    ctx.textBaseline = 'alphabetic';
    y = MARGIN;
  };
  fresh();
  let started = false;
  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi];
    const font = b.mono ? `${b.size}px "Courier New", monospace` : `${b.bold ? '700 ' : ''}${b.size}px "Helvetica Neue", Arial, "Segoe UI", sans-serif`;
    ctx!.font = font;
    const maxW = PW - MARGIN * 2 - b.indent;
    const lines: string[] = [];
    let line = '';
    for (const w of b.text.split(/(\s+)/)) {
      const test = line + w;
      if (ctx!.measureText(test).width <= maxW || !line) {
        if (ctx!.measureText(test).width > maxW) {
          for (const ch of w) {
            if (ctx!.measureText(line + ch).width > maxW) {
              lines.push(line);
              line = ch;
            } else line += ch;
          }
        } else line = test;
      } else {
        lines.push(line.trimEnd());
        line = w.trimStart();
      }
    }
    if (line.trim()) lines.push(line.trimEnd());
    const lh = Math.round(b.size * 1.42);
    if (started) y += b.gap;
    started = true;
    for (const l of lines) {
      if (y + lh > PH - MARGIN) {
        pages.push(canvas);
        if (pages.length >= 400) throw new Error('pdf_too_large');
        fresh();
        ctx!.font = font;
      }
      y += lh;
      ctx!.fillStyle = b.bold ? '#030712' : '#1f2937';
      ctx!.fillText(l, MARGIN + b.indent, y - Math.round(b.size * 0.3));
    }
    onProgress?.(35 + (bi / blocks.length) * 45);
  }
  pages.push(canvas);
  return pages;
}

export async function blocksToPdf(blocks: Block[], name: string, onProgress?: Progress): Promise<BlobMeta> {
  const canvases = await renderPageCanvases(blocks, onProgress);
  const pages: PdfJpegPage[] = [];
  for (const c of canvases) pages.push({ jpeg: await toBytes(c, 'image/jpeg', 0.9), w: PW, h: PH, wPt: 595.28, hPt: 841.89 });
  onProgress?.(95);
  return { blob: new Blob([buildPdf(pages) as BlobPart], { type: 'application/pdf' }), name };
}

async function convertToPdf(file: File, onProgress?: Progress): Promise<BlobMeta> {
  onProgress?.(15);
  const doc = await loadDoc(file, onProgress);
  onProgress?.(30);
  return blocksToPdf(doc.blocks, safeName(file.name, 'pdf'), onProgress);
}

async function pagesToImages(canvases: HTMLCanvasElement[], file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  const blobs: Blob[] = [];
  for (let i = 0; i < canvases.length; i++) {
    blobs.push(await encodeCanvas(canvases[i], to));
    canvases[i].width = canvases[i].height = 0;
    onProgress?.(80 + ((i + 1) / canvases.length) * 15);
  }
  if (blobs.length === 1) return { blob: blobs[0], name: safeName(file.name, to) };
  const pad = String(blobs.length).length;
  const base = stripExt(file.name).replace(/[\\/:*?"<>|]/g, '_');
  const zip = await createZip(blobs.map((b, i) => ({ name: `${base}-${String(i + 1).padStart(pad, '0')}.${to}`, blob: b })));
  return { blob: zip, name: safeName(file.name, 'zip') };
}

async function convertDocImages(file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  const doc = await loadDoc(file, onProgress);
  return pagesToImages(await renderPageCanvases(doc.blocks, onProgress), file, to, onProgress);
}

async function convertPdfImages(file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  const { openPdf, renderPage } = await import('./pdf_engine');
  const doc = await openPdf(file);
  if (doc.numPages > 300) throw new Error('pdf_too_many_pages');
  const out: HTMLCanvasElement[] = [];
  const blobs: Blob[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const c = await renderPage(doc, i);
    blobs.push(await encodeCanvas(c, to));
    c.width = c.height = 0;
    onProgress?.(5 + (i / doc.numPages) * 90);
  }
  void out;
  if (blobs.length === 1) return { blob: blobs[0], name: safeName(file.name, to) };
  const pad = String(blobs.length).length;
  const base = stripExt(file.name).replace(/[\\/:*?"<>|]/g, '_');
  const zip = await createZip(blobs.map((b, i) => ({ name: `${base}-${String(i + 1).padStart(pad, '0')}.${to}`, blob: b })));
  return { blob: zip, name: safeName(file.name, 'zip') };
}

export async function docOutput(doc: Doc, to: string, name: string, onProgress?: Progress): Promise<BlobMeta> {
  switch (to) {
    case 'pdf': return blocksToPdf(doc.blocks, name, onProgress);
    case 'docx': return { blob: await blocksToDocx(doc.blocks), name };
    case 'odt': return { blob: await blocksToOdt(doc.blocks), name };
    case 'rtf': return { blob: new Blob([blocksToRtf(doc.blocks)], { type: 'application/rtf' }), name };
    case 'epub': return { blob: await blocksToEpub(doc.blocks, doc.title), name };
    case 'txt': return { blob: new Blob([doc.html ? htmlToPlain(doc.html) : blocksToText(doc.blocks)], { type: 'text/plain' }), name };
    case 'html': return { blob: new Blob([wrapHtml(doc.html ?? blocksToHtml(doc.blocks), doc.title)], { type: 'text/html' }), name };
    case 'md': return { blob: new Blob([htmlToMd(doc.html ?? blocksToHtml(doc.blocks))], { type: 'text/markdown' }), name };
    default: throw new Error('unsupported_target');
  }
}

async function convertDoc(file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  onProgress?.(15);
  const doc = await loadDoc(file, onProgress);
  onProgress?.(65);
  return docOutput(doc, to, safeName(file.name, to), onProgress);
}

// ---------------------------------------------------------------- tables / data
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function findRows(v: unknown, depth: number): Record<string, unknown>[] | null {
  if (Array.isArray(v) && v.length && v.every(isObj)) return v as Record<string, unknown>[];
  if (isObj(v) && depth < 3) {
    for (const x of Object.values(v)) {
      const r = findRows(x, depth + 1);
      if (r) return r;
    }
  }
  return null;
}

const cell = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function tableOf(data: unknown): string[][] {
  let arr: unknown = data;
  if (isObj(arr)) arr = findRows(arr, 0) ?? [arr];
  if (!Array.isArray(arr) || !arr.length) throw new Error('csv_needs_rows');
  if (arr.every(isObj)) {
    const keys = Array.from(new Set(arr.flatMap((o) => Object.keys(o))));
    return [keys, ...arr.map((o) => keys.map((k) => cell((o as Record<string, unknown>)[k])))];
  }
  if (arr.every(Array.isArray)) return arr.map((r) => (r as unknown[]).map(cell));
  return [['value'], ...arr.map((v) => [cell(v)])];
}

function rowsToRecords(rows: string[][]): Record<string, string>[] {
  if (!rows.length) return [];
  const used = new Set<string>();
  const head = rows[0].map((h, i) => {
    let name = h.trim() || `col${i + 1}`;
    while (used.has(name)) name += '_';
    used.add(name);
    return name;
  });
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

const BOM = '\uFEFF';
const sqlIdent = (name: string) => stripExt(name).replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'data';

export interface Loaded {
  data: unknown;
  sheet: string[][] | null;
}

export async function loadData(file: File): Promise<Loaded> {
  const from = getExt(file.name);
  let sheet: string[][] | null = null;
  let data: unknown;
  if (from === 'xlsx') sheet = await readXlsx(await file.arrayBuffer());
  else if (from === 'ods') sheet = await readOds(await file.arrayBuffer());
  if (sheet) {
    if (!sheet.length) throw new Error('csv_needs_rows');
    data = rowsToRecords(sheet);
  } else data = parseData(await readText(file), from);
  return { data, sheet };
}

/** Several tables -> one table (rows appended, columns unioned). */
export function mergeLoaded(parts: Loaded[]): Loaded {
  const rows = parts.map((p) => tableOf(p.sheet ?? p.data));
  const head = Array.from(new Set(rows.flatMap((r) => r[0])));
  const merged = rows.flatMap((r) => r.slice(1).map((row) => Object.fromEntries(r[0].map((h, i) => [h, row[i] ?? '']))));
  const table = [head, ...merged.map((o) => head.map((h) => o[h] ?? ''))];
  return { data: merged, sheet: table };
}

async function convertData(file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  onProgress?.(25);
  const loaded = await loadData(file);
  onProgress?.(55);
  return dataOutput(loaded, to, file.name, onProgress);
}

export async function dataOutput({ data, sheet }: Loaded, to: string, fileName: string, onProgress?: Progress): Promise<BlobMeta> {
  const file = { name: fileName };
  const rows = (): string[][] => sheet ?? tableOf(data);
  const text = (s: string, type: string): BlobMeta => ({ blob: new Blob([s], { type }), name: safeName(file.name, to) });
  switch (to) {
    case 'xlsx': return { blob: await writeXlsx(rows()), name: safeName(file.name, 'xlsx') };
    case 'ods': return { blob: await writeOds(rows()), name: safeName(file.name, 'ods') };
    case 'sql': return text(toSql(rows(), sqlIdent(file.name)), 'application/sql');
    case 'csv':
    case 'tsv': return text(BOM + (sheet ? toCsv(sheet, to === 'csv' ? ',' : '\t') : serializeData(data, to)), 'text/csv');
    case 'html': {
      const [head, ...body] = rows();
      const table =
        `<table>\n<thead><tr>${head.map((k) => `<th>${escapeHtml(k)}</th>`).join('')}</tr></thead>\n<tbody>\n` +
        body.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('\n') +
        '\n</tbody>\n</table>';
      return text(wrapHtml(table, stripExt(file.name)), 'text/html');
    }
    case 'md': {
      const [head, ...body] = rows();
      const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
      return text([`| ${head.map(esc).join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...body.map((r) => `| ${r.map(esc).join(' | ')} |`)].join('\n') + '\n', 'text/markdown');
    }
    case 'pdf': {
      let blocks: Block[];
      try {
        const [head, ...body] = rows();
        blocks = [
          { text: head.join('   |   '), size: 26, bold: true, mono: false, indent: 0, gap: 6 },
          ...body.map((r) => ({ text: r.join('   |   '), size: 26, bold: false, mono: false, indent: 0, gap: 4 })),
        ];
      } catch {
        blocks = serializeData(data, 'json').split('\n').map((l) => ({ text: l || ' ', size: 24, bold: false, mono: true, indent: 0, gap: 2 }));
      }
      return blocksToPdf(blocks, safeName(file.name, 'pdf'), onProgress);
    }
    default: return text(serializeData(data, to === 'yml' ? 'yaml' : to), 'text/plain');
  }
}

// ---------------------------------------------------------------- fonts
async function convertFont(file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  const from = getExt(file.name);
  const ab = await file.arrayBuffer();
  onProgress?.(30);
  const sfnt = from === 'woff' ? await woffToSfnt(ab) : from === 'eot' ? eotToSfnt(ab) : new Uint8Array(ab);
  const flavor = fontFlavor(sfnt.buffer.slice(sfnt.byteOffset, sfnt.byteOffset + sfnt.byteLength) as ArrayBuffer);
  if (!flavor) throw new Error('font_invalid');
  const name = safeName(file.name, to);
  if (to === 'woff') return { blob: new Blob([(await sfntToWoff(sfnt.slice().buffer as ArrayBuffer)) as BlobPart], { type: 'font/woff' }), name };
  if (to === 'eot') return { blob: new Blob([sfntToEot(sfnt) as BlobPart], { type: 'application/vnd.ms-fontobject' }), name };
  if ((to === 'ttf' && flavor !== 'ttf') || (to === 'otf' && flavor !== 'otf')) throw new Error('font_mismatch');
  return { blob: new Blob([sfnt as BlobPart], { type: to === 'ttf' ? 'font/ttf' : 'font/otf' }), name };
}

// ---------------------------------------------------------------- GIS
async function convertGis(file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  const from = getExt(file.name);
  let features: Feature[];
  if (from === 'kmz') {
    const files = await readZip(await file.arrayBuffer());
    const name = files.has('doc.kml') ? 'doc.kml' : Array.from(files.keys()).find((k) => k.toLowerCase().endsWith('.kml'));
    if (!name) throw new Error('invalid_zip');
    features = parseKml(utf8(files.get(name)));
  } else if (from === 'csv') features = csvToFeatures(parseCsv(await readText(file)));
  else {
    const text = await readText(file);
    features = from === 'kml' ? parseKml(text) : from === 'gpx' ? parseGpx(text) : parseGeoJson(text);
  }
  onProgress?.(60);
  if (!features.length) throw new Error('gis_empty');
  const mk = (s: string, type: string): BlobMeta => ({ blob: new Blob([s], { type }), name: safeName(file.name, to) });
  switch (to) {
    case 'geojson': return mk(toGeoJson(features), 'application/geo+json');
    case 'kml': return mk(toKml(features), 'application/vnd.google-earth.kml+xml');
    case 'gpx': return mk(toGpx(features), 'application/gpx+xml');
    case 'csv': return mk(BOM + toCsv(featuresToCsvRows(features), ','), 'text/csv');
    case 'kmz': {
      const zip = await createZip([{ name: 'doc.kml', blob: new Blob([toKml(features)], { type: 'text/xml' }) }]);
      return { blob: new Blob([zip], { type: 'application/vnd.google-earth.kmz' }), name: safeName(file.name, 'kmz') };
    }
    default: throw new Error('unsupported_target');
  }
}

// ---------------------------------------------------------------- 3D
async function loadMesh(file: File): Promise<Mesh> {
  const from = getExt(file.name);
  if (from === 'obj') return parseObj(await readText(file));
  if (from === 'stl') return parseStl(await file.arrayBuffer());
  if (from === 'ply') return parsePly(await file.arrayBuffer());
  if (from === 'glb') {
    const { json, bin } = splitGlb(await file.arrayBuffer());
    return meshFromGltf(json, buffersOf(json, bin));
  }
  const json = JSON.parse(await readText(file));
  return meshFromGltf(json, buffersOf(json, null));
}

async function convertMesh(file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  const mesh = await loadMesh(file);
  onProgress?.(65);
  const name = safeName(file.name, to);
  const bin = (b: Uint8Array, type: string): BlobMeta => ({ blob: new Blob([b as BlobPart], { type }), name });
  switch (to) {
    case 'obj': return { blob: new Blob([toObj(mesh)], { type: 'model/obj' }), name };
    case 'stl': return bin(toStl(mesh), 'model/stl');
    case 'ply': return bin(toPly(mesh), 'application/octet-stream');
    case 'glb': return bin(meshToGlb(mesh), 'model/gltf-binary');
    case 'gltf': return { blob: new Blob([glbToGltf(meshToGlb(mesh).slice().buffer as ArrayBuffer)], { type: 'model/gltf+json' }), name };
    default: throw new Error('unsupported_target');
  }
}

async function convertModel(file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  onProgress?.(30);
  if (to === 'gltf') return { blob: new Blob([glbToGltf(await file.arrayBuffer())], { type: 'model/gltf+json' }), name: safeName(file.name, 'gltf') };
  return { blob: new Blob([gltfToGlb(await readText(file)) as BlobPart], { type: 'model/gltf-binary' }), name: safeName(file.name, 'glb') };
}

// ---------------------------------------------------------------- archives
async function convertArchive(file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  const from = getExt(file.name);
  let entries: Entry[];
  const raw = new Uint8Array(await file.arrayBuffer());
  onProgress?.(25);
  if (from === 'zip') entries = Array.from((await readZip(raw.buffer as ArrayBuffer)).entries()).map(([name, data]) => ({ name, data }));
  else if (from === '7z' || from === 'rar' || from === 'bz2' || from === 'xz') {
    const { extractWith7z } = await import('./sevenzip_engine');
    entries = await extractWith7z(raw, from);
    if (entries.length === 1 && (isTar(entries[0].data) || /\.tar$/i.test(entries[0].name))) entries = readTar(entries[0].data);
  } else {
    const bytes = from === 'tar' ? raw : await gunzip(raw);
    if (from === 'tar' || isTar(bytes)) entries = readTar(bytes);
    else entries = [{ name: stripExt(file.name), data: bytes }];
  }
  if (!entries.length) throw new Error('invalid_zip');
  const names = uniqueNames(entries.map((e) => e.name));
  entries = entries.map((e, i) => ({ ...e, name: names[i] }));
  onProgress?.(60);
  if (to === 'zip') return { blob: await createZip(entries.map((e) => ({ name: e.name, blob: new Blob([e.data as BlobPart]) }))), name: safeName(file.name, 'zip') };
  if (to === '7z') {
    const { create7z } = await import('./sevenzip_engine');
    return { blob: new Blob([(await create7z(entries)) as BlobPart], { type: 'application/x-7z-compressed' }), name: safeName(file.name, '7z') };
  }
  const tar = writeTar(entries);
  if (to === 'tar') return { blob: new Blob([tar as BlobPart], { type: 'application/x-tar' }), name: safeName(file.name, 'tar') };
  return { blob: new Blob([(await gzip(tar)) as BlobPart], { type: 'application/gzip' }), name: safeName(file.name, 'tgz') };
}

// ---------------------------------------------------------------- dispatch
export async function convertExtra(engine: string, file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  switch (engine) {
    case 'pdf': return convertToPdf(file, onProgress);
    case 'pdfimg': return convertPdfImages(file, to, onProgress);
    case 'docimg': return convertDocImages(file, to, onProgress);
    case 'doc2': return convertDoc(file, to, onProgress);
    case 'data': return convertData(file, to, onProgress);
    case 'font': return convertFont(file, to, onProgress);
    case 'gis': return convertGis(file, to, onProgress);
    case 'mesh': return convertMesh(file, to, onProgress);
    case 'model': return convertModel(file, to, onProgress);
    case 'archive': return convertArchive(file, to, onProgress);
    case 'cad': {
      const { cadToSvg } = await import('./cad_engine');
      const svg = await cadToSvg(new Uint8Array(await file.arrayBuffer()), getExt(file.name) as 'dwg' | 'dxf');
      return { blob: new Blob([svg], { type: 'image/svg+xml' }), name: safeName(file.name, 'svg') };
    }
    default: throw new Error('unsupported_conversion');
  }
}
