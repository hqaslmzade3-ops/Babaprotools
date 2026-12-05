// Text based conversions: documents (MD/HTML/TXT/DOCX), data (JSON/CSV/YAML/TOML/XML) and subtitles.
// Uses well-tested libraries (yaml, smol-toml, marked, turndown) instead of hand-written parsers.
import { parse as parseYamlLib, parseAllDocuments, stringify as stringifyYaml } from 'yaml';
import { parse as parseTomlLib, stringify as stringifyTomlLib } from 'smol-toml';
import { marked } from 'marked';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import { getExt, safeName } from './converter';
import type { BlobMeta } from './converter';

type Progress = ((p: number) => void) | undefined;

// ---------------------------------------------------------------- text decoding
/** UTF-8 (with/without BOM), UTF-16 BOM, and a heuristic fallback for legacy Turkish / Cyrillic files. */
export function decodeText(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder('utf-8').decode(b.subarray(3));
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    let high = 0;
    let runs = 0;
    let prev = false;
    for (const x of b) {
      const h = x >= 0x80;
      if (h) {
        high++;
        if (!prev) runs++;
      }
      prev = h;
    }
    // Cyrillic words are long runs of high bytes; Turkish letters are isolated between ASCII letters.
    return new TextDecoder(runs && high / runs >= 1.6 ? 'windows-1251' : 'windows-1254').decode(b);
  }
}

export async function readText(file: File): Promise<string> {
  return decodeText(await file.arrayBuffer());
}

// ---------------------------------------------------------------- html helpers
export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function wrapHtml(body: string, title = 'Converted'): string {
  return `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;line-height:1.6}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4px 8px}pre{background:#f4f4f5;padding:12px;overflow:auto}img{max-width:100%}</style>\n</head>\n<body>\n${body}\n</body>\n</html>`;
}

const BLOCKED_TAGS = 'script,style,iframe,object,embed,link,meta,base,form,frame,frameset,applet,noscript,template';

export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll(BLOCKED_TAGS).forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const a of Array.from(el.attributes)) {
      const n = a.name.toLowerCase();
      const v = Array.from(a.value).filter((c) => c.charCodeAt(0) > 32).join('');
      if (n.startsWith('on') || n === 'srcdoc') el.removeAttribute(a.name);
      else if (['href', 'src', 'xlink:href', 'action', 'formaction', 'poster', 'data'].includes(n) && (/^(javascript|vbscript):/i.test(v) || /^data:(?!image\/(png|jpe?g|gif|webp);)/i.test(v))) {
        el.removeAttribute(a.name);
      }
    }
  });
  return doc.body.innerHTML;
}

const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'TR', 'PRE', 'BLOCKQUOTE', 'UL', 'OL', 'TABLE', 'SECTION', 'ARTICLE', 'HR']);

export function htmlToPlain(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,head,noscript').forEach((n) => n.remove());
  let out = '';
  const walk = (n: Node) => {
    if (n.nodeType === 3) {
      out += (n.textContent ?? '').replace(/\s+/g, ' ');
      return;
    }
    if (n.nodeType !== 1) return;
    const el = n as Element;
    const block = BLOCK_TAGS.has(el.tagName);
    if (el.tagName === 'BR') out += '\n';
    if (block) out += '\n';
    if (el.tagName === 'LI') out += '• ';
    el.childNodes.forEach(walk);
    if (el.tagName === 'TD' || el.tagName === 'TH') out += '\t';
    if (block) out += '\n';
  };
  walk(doc.body);
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function mdToHtml(md: string): string {
  return sanitizeHtml(marked.parse(md, { gfm: true, async: false }) as string);
}

export function mdStrip(md: string): string {
  return htmlToPlain(mdToHtml(md));
}

let turndown: TurndownService | null = null;
export function htmlToMd(html: string): string {
  if (!turndown) {
    turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*' });
    turndown.use(gfm);
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,head,noscript').forEach((n) => n.remove());
  return turndown.turndown(doc.body.innerHTML).trim() + '\n';
}

// ---------------------------------------------------------------- documents
export async function convertDocument(file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  const from = getExt(file.name);
  onProgress?.(25);
  let html: string;
  let plain: string | null = null;
  if (from === 'docx') {
    const mammoth = await import('./docx_reader');
    const r = await mammoth.readDocx(await file.arrayBuffer());
    html = r.html;
    plain = r.text;
  } else {
    const text = await readText(file);
    if (from === 'md') {
      if (to === 'txt') return { blob: new Blob([mdStrip(text)], { type: 'text/plain' }), name: safeName(file.name, 'txt') };
      html = mdToHtml(text);
    } else if (from === 'html' || from === 'htm') html = text;
    else if (to === 'md') return { blob: new Blob([text], { type: 'text/markdown' }), name: safeName(file.name, 'md') };
    else html = `<pre>${escapeHtml(text)}</pre>`;
  }
  onProgress?.(70);
  if (to === 'html') return { blob: new Blob([wrapHtml(html)], { type: 'text/html' }), name: safeName(file.name, 'html') };
  if (to === 'md') return { blob: new Blob([htmlToMd(html)], { type: 'text/markdown' }), name: safeName(file.name, 'md') };
  if (to === 'txt') return { blob: new Blob([plain ?? htmlToPlain(html)], { type: 'text/plain' }), name: safeName(file.name, 'txt') };
  throw new Error('unsupported_target');
}

// ---------------------------------------------------------------- CSV
export function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 12);
  let best = ',';
  let bestScore = 0;
  for (const c of [',', ';', '\t', '|']) {
    const counts = lines.map((l) => {
      let n = 0;
      let q = false;
      for (const ch of l) {
        if (ch === '"') q = !q;
        else if (ch === c && !q) n++;
      }
      return n;
    });
    if (!counts.length || counts[0] === 0) continue;
    const consistent = counts.every((n) => n === counts[0]);
    const score = (consistent ? 1000 : 0) + counts.filter((n) => n === counts[0]).length * 10 + counts[0];
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

export function parseCsv(text: string, delim?: string): Record<string, string>[] {
  const d = delim ?? detectDelimiter(text);
  const rows: string[][] = [];
  let cur = '';
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQuotes = false;
      } else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === d) {
      row.push(cur);
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      cur = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else cur += ch;
  }
  if (cur !== '' || row.length) {
    row.push(cur);
    if (row.some((c) => c !== '')) rows.push(row);
  }
  if (!rows.length) return [];
  const used = new Set<string>();
  const headers = rows[0].map((h, i) => {
    let name = h.trim() || `col${i + 1}`;
    while (used.has(name)) name += '_';
    used.add(name);
    return name;
  });
  return rows.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])));
}

/** Numbers and booleans only when the text round-trips exactly (keeps 007, 30.50, phone numbers as text). */
function inferValue(v: string): unknown {
  if (/^-?(0|[1-9]\d{0,14})(\.\d*[1-9])?$/.test(v)) return Number(v);
  if (v === 'true') return true;
  if (v === 'false') return false;
  return v;
}

function inferTypes(rows: Record<string, string>[]): Record<string, unknown>[] {
  return rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, inferValue(v)])));
}

export function toCsv(data: unknown, delim: string): string {
  let arr: unknown[];
  if (Array.isArray(data)) arr = data;
  else if (data && typeof data === 'object') arr = [data];
  else throw new Error('csv_needs_rows');
  if (!arr.length) return '';
  const isRec = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o);
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return s.includes(delim) || s.includes('"') || s.includes('\n') || s.includes('\r') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  if (arr.every(Array.isArray)) return (arr as unknown[][]).map((r) => r.map(esc).join(delim)).join('\n');
  if (!arr.every(isRec)) return ['value', ...arr.map(esc)].join('\n');
  const headers = Array.from(new Set(arr.flatMap((o) => Object.keys(o))));
  return [headers.map(esc).join(delim), ...arr.map((row) => headers.map((h) => esc(row[h])).join(delim))].join('\n');
}

// ---------------------------------------------------------------- XML
function xmlNode(el: Element): unknown {
  const attrs = Array.from(el.attributes).filter((a) => a.name !== 'xmlns' && !a.name.startsWith('xmlns:'));
  const kids = Array.from(el.children);
  const text = Array.from(el.childNodes)
    .filter((n) => n.nodeType === 3 || n.nodeType === 4)
    .map((n) => n.textContent ?? '')
    .join('')
    .trim();
  if (!kids.length && !attrs.length) return text;
  const obj: Record<string, unknown> = {};
  for (const a of attrs) obj[`@${a.name}`] = a.value;
  for (const child of kids) {
    const val = xmlNode(child);
    if (child.tagName in obj) {
      const ex = obj[child.tagName];
      if (Array.isArray(ex)) ex.push(val);
      else obj[child.tagName] = [ex, val];
    } else obj[child.tagName] = val;
  }
  if (text) obj['#text'] = text;
  return obj;
}

export function xmlToJson(text: string): unknown {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length || !doc.documentElement) throw new Error('invalid_xml');
  return xmlNode(doc.documentElement);
}

const xmlName = (k: string) => {
  const n = k.replace(/[^A-Za-z0-9_.:-]/g, '_');
  return /^[A-Za-z_]/.test(n) ? n : `_${n}`;
};
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function nodeToXml(v: unknown, name: string, pad: string): string {
  if (Array.isArray(v)) return v.map((x) => nodeToXml(x, name, pad)).join('\n');
  if (isObj(v)) {
    const attrs = Object.entries(v).filter(([k]) => k.startsWith('@')).map(([k, x]) => ` ${xmlName(k.slice(1))}="${escapeHtml(String(x)).replace(/"/g, '&quot;')}"`).join('');
    const kids = Object.entries(v).filter(([k]) => !k.startsWith('@') && k !== '#text');
    const text = v['#text'] !== undefined ? escapeHtml(String(v['#text'])) : '';
    if (!kids.length) return `${pad}<${name}${attrs}>${text}</${name}>`;
    return `${pad}<${name}${attrs}>${text ? '\n' + pad + '  ' + text : ''}\n${kids.map(([k, x]) => nodeToXml(x, xmlName(k), pad + '  ')).join('\n')}\n${pad}</${name}>`;
  }
  return `${pad}<${name}>${escapeHtml(String(v ?? ''))}</${name}>`;
}

export function toXml(data: unknown): string {
  const body = Array.isArray(data) ? `<root>\n${nodeToXml(data, 'item', '  ')}\n</root>` : isObj(data) ? nodeToXml(data, 'root', '') : nodeToXml(data, 'root', '');
  return `<?xml version="1.0" encoding="UTF-8"?>\n${body}\n`;
}

// ---------------------------------------------------------------- data
function parseNdjson(text: string): unknown[] {
  return text.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
}

function dropNulls(v: unknown): unknown {
  if (Array.isArray(v)) return v.filter((x) => x !== null && x !== undefined).map(dropNulls);
  if (isObj(v)) return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined).map(([k, x]) => [k, dropNulls(x)]));
  return v;
}

export function parseData(text: string, from: string): unknown {
  switch (from) {
    case 'json':
      try {
        return JSON.parse(text);
      } catch {
        try {
          return parseNdjson(text);
        } catch {
          throw new Error('invalid_json');
        }
      }
    case 'ndjson':
      try {
        return parseNdjson(text);
      } catch {
        throw new Error('invalid_json');
      }
    case 'csv':
      return inferTypes(parseCsv(text));
    case 'tsv':
      return inferTypes(parseCsv(text, '\t'));
    case 'yaml':
    case 'yml': {
      const docs = parseAllDocuments(text);
      if (docs.some((d) => d.errors.length)) throw new Error('invalid_yaml');
      return docs.length > 1 ? docs.map((d) => d.toJS()) : (docs[0]?.toJS() ?? parseYamlLib(text));
    }
    case 'toml':
      try {
        return parseTomlLib(text);
      } catch {
        throw new Error('invalid_toml');
      }
    case 'xml':
      return xmlToJson(text);
    default:
      throw new Error('unsupported_source');
  }
}

export function serializeData(data: unknown, to: string): string {
  switch (to) {
    case 'json': return JSON.stringify(data, null, 2);
    case 'ndjson': return (Array.isArray(data) ? data : [data]).map((row) => JSON.stringify(row)).join('\n');
    case 'csv': return toCsv(data, ',');
    case 'tsv': return toCsv(data, '\t');
    case 'yaml':
    case 'yml': return stringifyYaml(data);
    case 'toml': {
      const clean = dropNulls(data);
      return stringifyTomlLib((isObj(clean) ? clean : { items: clean }) as Record<string, unknown>) + '\n';
    }
    case 'xml': return toXml(data);
    default: throw new Error('unsupported_target');
  }
}

// ---------------------------------------------------------------- subtitles
export interface Cue {
  start: number;
  end: number;
  text: string;
}

function parseTime(s: string): number {
  const m = s.trim().replace(',', '.').match(/(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return 0;
  return (m[1] ? Number(m[1]) * 3600 : 0) + Number(m[2]) * 60 + Number(m[3]);
}

function fmtTime(t: number, kind: 'srt' | 'vtt' | 'ass' | 'sbv'): string {
  const total = Math.max(0, Math.round(t * 1000));
  const ms = total % 1000;
  const s = Math.floor(total / 1000) % 60;
  const m = Math.floor(total / 60000) % 60;
  const h = Math.floor(total / 3600000);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  if (kind === 'ass') return `${h}:${p(m)}:${p(s)}.${p(Math.round(ms / 10) % 100)}`;
  if (kind === 'sbv') return `${h}:${p(m)}:${p(s)}.${p(ms, 3)}`;
  return `${p(h)}:${p(m)}:${p(s)}${kind === 'srt' ? ',' : '.'}${p(ms, 3)}`;
}

const TIMING = /([\d:.,]+)\s*-->\s*([\d:.,]+)/;

function parseCueBlocks(text: string): Cue[] {
  const out: Cue[] = [];
  for (const block of text.replace(/^\uFEFF/, '').split(/\r?\n[ \t]*\r?\n/)) {
    const lines = block.split(/\r?\n/);
    const i = lines.findIndex((l) => TIMING.test(l));
    if (i < 0 || /^(NOTE|STYLE|REGION)\b/.test(lines[0])) continue;
    const m = lines[i].match(TIMING)!;
    out.push({ start: parseTime(m[1]), end: parseTime(m[2]), text: lines.slice(i + 1).join('\n').trim() });
  }
  return out;
}

function parseAss(text: string): Cue[] {
  const out: Cue[] = [];
  let fmt: string[] = [];
  let inEvents = false;
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (/^\[.*\]$/.test(line)) inEvents = /^\[events\]$/i.test(line);
    else if (inEvents && /^Format:/i.test(line) && !fmt.length) fmt = line.slice(7).split(',').map((s) => s.trim().toLowerCase());
    else if (/^Dialogue:/i.test(line)) {
      const cols = fmt.length || 10;
      const parts = line.slice(9).split(',');
      const textIdx = fmt.indexOf('text') >= 0 ? fmt.indexOf('text') : cols - 1;
      const startIdx = fmt.indexOf('start') >= 0 ? fmt.indexOf('start') : 1;
      const endIdx = fmt.indexOf('end') >= 0 ? fmt.indexOf('end') : 2;
      const txt = parts.slice(textIdx).join(',').replace(/\{[^}]*\}/g, '').replace(/\\[Nn]/g, '\n').trim();
      if (txt) out.push({ start: parseTime(parts[startIdx]), end: parseTime(parts[endIdx]), text: txt });
    }
  }
  return out;
}

function parseSbv(text: string): Cue[] {
  const out: Cue[] = [];
  for (const block of text.replace(/^\uFEFF/, '').split(/\r?\n[ \t]*\r?\n/)) {
    const lines = block.split(/\r?\n/).filter((l) => l.trim());
    const m = lines[0]?.match(/^([\d:.]+)\s*,\s*([\d:.]+)/);
    if (m) out.push({ start: parseTime(m[1]), end: parseTime(m[2]), text: lines.slice(1).join('\n') });
  }
  return out;
}

export function parseCues(text: string, ext: string): Cue[] {
  if (ext === 'ass' || ext === 'ssa') return parseAss(text);
  if (ext === 'sbv') return parseSbv(text);
  return parseCueBlocks(text);
}

export function serializeCues(cues: Cue[], to: string): string {
  switch (to) {
    case 'srt': return cues.map((c, i) => `${i + 1}\n${fmtTime(c.start, 'srt')} --> ${fmtTime(c.end, 'srt')}\n${c.text}`).join('\n\n') + '\n';
    case 'vtt': return 'WEBVTT\n\n' + cues.map((c) => `${fmtTime(c.start, 'vtt')} --> ${fmtTime(c.end, 'vtt')}\n${c.text}`).join('\n\n') + '\n';
    case 'sbv': return cues.map((c) => `${fmtTime(c.start, 'sbv')},${fmtTime(c.end, 'sbv')}\n${c.text}`).join('\n\n') + '\n';
    case 'ass':
      return (
        '[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,44,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,2,1,2,20,20,30,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n' +
        cues.map((c) => `Dialogue: 0,${fmtTime(c.start, 'ass')},${fmtTime(c.end, 'ass')},Default,,0,0,0,,${c.text.replace(/\r?\n/g, '\\N')}`).join('\n') +
        '\n'
      );
    case 'txt': return cues.map((c) => c.text.replace(/<[^>]+>/g, '')).join('\n') + '\n';
    default: throw new Error('unsupported_target');
  }
}

export async function convertSubtitle(file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  const from = getExt(file.name);
  const cues = parseCues(await readText(file), from);
  onProgress?.(60);
  if (!cues.length) throw new Error('subtitle_empty');
  return { blob: new Blob([serializeCues(cues, to)], { type: 'text/plain' }), name: safeName(file.name, to) };
}
