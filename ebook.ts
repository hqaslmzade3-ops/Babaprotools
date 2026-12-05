// Readers (RTF, EPUB, FB2, PPTX, ODP) -> HTML, and an EPUB writer.
import { createZip } from './zip';
import { readZip, utf8 } from './zipread';
import type { Block } from './blocks';

const parse = (s: string, type: DOMParserSupportedType) => new DOMParser().parseFromString(s, type);
const h = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------------------------------------------------------------- RTF
export function rtfToHtml(rtf: string): string {
  const skipDest = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'footnote', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'generator', 'listtable', 'listoverridetable', 'rsidtbl', 'fldinst']);
  const paras: string[] = [];
  let cur = '';
  const stack: { skip: boolean; uc: number }[] = [];
  let skip = false;
  let uc = 1;
  let skipChars = 0;
  const cp = new TextDecoder('windows-1252');
  let i = 0;
  const flush = () => {
    paras.push(cur);
    cur = '';
  };
  while (i < rtf.length) {
    const ch = rtf[i];
    if (ch === '{') {
      stack.push({ skip, uc });
      i++;
      if (rtf[i] === '\\' && rtf[i + 1] === '*') {
        skip = true;
      }
    } else if (ch === '}') {
      const s = stack.pop();
      if (s) {
        skip = s.skip;
        uc = s.uc;
      }
      i++;
    } else if (ch === '\\') {
      i++;
      const c = rtf[i];
      if (c === '\\' || c === '{' || c === '}') {
        if (!skip && !skipChars) cur += c;
        else if (skipChars) skipChars--;
        i++;
      } else if (c === "'") {
        const hex = parseInt(rtf.slice(i + 1, i + 3), 16);
        i += 3;
        if (skipChars) skipChars--;
        else if (!skip && Number.isFinite(hex)) cur += cp.decode(Uint8Array.of(hex));
      } else if (c === '~') {
        if (!skip) cur += '\u00a0';
        i++;
      } else if (c === '-' || c === '_') {
        i++;
      } else if (/[a-zA-Z]/.test(c)) {
        let w = '';
        while (/[a-zA-Z]/.test(rtf[i])) w += rtf[i++];
        let numStr = '';
        if (rtf[i] === '-' || /\d/.test(rtf[i])) {
          numStr += rtf[i++];
          while (/\d/.test(rtf[i])) numStr += rtf[i++];
        }
        if (rtf[i] === ' ') i++;
        const n = numStr ? parseInt(numStr, 10) : undefined;
        if (skipDest.has(w)) skip = true;
        else if (w === 'uc' && n !== undefined) uc = n;
        else if (w === 'u' && n !== undefined) {
          if (!skip) cur += String.fromCharCode(n < 0 ? n + 65536 : n);
          skipChars = uc;
        } else if (!skip && (w === 'par' || w === 'sect' || w === 'page')) flush();
        else if (!skip && w === 'line') cur += '\n';
        else if (!skip && w === 'tab') cur += '\t';
        else if (!skip && w === 'emdash') cur += '—';
        else if (!skip && w === 'endash') cur += '–';
        else if (!skip && w === 'bullet') cur += '•';
        else if (!skip && (w === 'lquote' || w === 'rquote')) cur += '’';
        else if (!skip && (w === 'ldblquote' || w === 'rdblquote')) cur += '”';
      } else i++;
    } else if (ch === '\r' || ch === '\n') {
      i++;
    } else {
      if (skipChars) skipChars--;
      else if (!skip) cur += ch;
      i++;
    }
  }
  if (cur.trim()) flush();
  return paras.map((p) => `<p>${h(p).replace(/\n/g, '<br>')}</p>`).join('\n');
}

// ---------------------------------------------------------------- EPUB
function resolvePath(base: string, rel: string): string {
  const parts = (base ? base.split('/') : []).concat(decodeURIComponent(rel.split('#')[0]).split('/'));
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p && p !== '.') out.push(p);
  }
  return out.join('/');
}

export async function epubToHtml(buf: ArrayBuffer): Promise<{ html: string; title: string }> {
  const files = await readZip(buf);
  const container = parse(utf8(files.get('META-INF/container.xml')), 'text/xml');
  const opfPath = container.getElementsByTagName('rootfile')[0]?.getAttribute('full-path');
  if (!opfPath || !files.has(opfPath)) throw new Error('invalid_zip');
  const opf = parse(utf8(files.get(opfPath)), 'text/xml');
  const dir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
  const manifest = new Map<string, string>();
  for (const it of Array.from(opf.getElementsByTagName('item'))) manifest.set(it.getAttribute('id') ?? '', it.getAttribute('href') ?? '');
  const title = opf.getElementsByTagName('dc:title')[0]?.textContent?.trim() ?? '';
  const out: string[] = [];
  for (const ref of Array.from(opf.getElementsByTagName('itemref')).slice(0, 800)) {
    const href = manifest.get(ref.getAttribute('idref') ?? '');
    if (!href) continue;
    const data = files.get(resolvePath(dir, href));
    if (!data || !/\.(x?html?)$/i.test(href)) continue;
    const doc = parse(utf8(data), 'text/html');
    doc.querySelectorAll('script,style,svg,img,link,meta').forEach((n) => n.remove());
    const body = doc.body.innerHTML.trim();
    if (body) out.push(body);
  }
  if (!out.length) throw new Error('invalid_zip');
  return { html: out.join('\n<hr>\n'), title };
}

function xhtml(title: string, body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><meta charset="utf-8"/><title>${h(title)}</title><style>body{font-family:serif;line-height:1.5}pre{white-space:pre-wrap}</style></head><body>\n${body}\n</body></html>`;
}

export async function blocksToEpub(blocks: Block[], title: string): Promise<Blob> {
  const chapters: { title: string; body: string }[] = [];
  let cur: { title: string; body: string } = { title, body: '' };
  for (const b of blocks) {
    const level = b.bold && b.size >= 44 ? 1 : b.bold && b.size >= 34 ? 2 : b.bold && b.size >= 30 ? 3 : 0;
    if (level === 1 && cur.body) {
      chapters.push(cur);
      cur = { title: b.text, body: '' };
    } else if (level === 1) cur.title = b.text;
    cur.body += level ? `<h${level}>${h(b.text)}</h${level}>\n` : b.mono ? `<pre>${h(b.text)}</pre>\n` : `<p>${h(b.text)}</p>\n`;
  }
  if (cur.body) chapters.push(cur);
  if (!chapters.length) chapters.push({ title, body: '<p></p>' });
  const id = `urn:uuid:${crypto.randomUUID()}`;
  const when = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const items = chapters.map((_, i) => `<item id="c${i + 1}" href="ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('');
  const spine = chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('');
  const opf = `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">${id}</dc:identifier><dc:title>${h(title)}</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">${when}</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>${items}</manifest><spine toc="ncx">${spine}</spine></package>`;
  const nav = xhtml('Contents', `<nav epub:type="toc"><ol>${chapters.map((c, i) => `<li><a href="ch${i + 1}.xhtml">${h(c.title)}</a></li>`).join('')}</ol></nav>`);
  const ncx = `<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${id}"/></head><docTitle><text>${h(title)}</text></docTitle><navMap>${chapters.map((c, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${h(c.title)}</text></navLabel><content src="ch${i + 1}.xhtml"/></navPoint>`).join('')}</navMap></ncx>`;
  const b = (s: string, t = 'application/xml') => new Blob([s], { type: t });
  const zip = await createZip([
    { name: 'mimetype', blob: b('application/epub+zip', 'text/plain'), store: true },
    { name: 'META-INF/container.xml', blob: b('<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>') },
    { name: 'OEBPS/content.opf', blob: b(opf) },
    { name: 'OEBPS/nav.xhtml', blob: b(nav) },
    { name: 'OEBPS/toc.ncx', blob: b(ncx) },
    ...chapters.map((c, i) => ({ name: `OEBPS/ch${i + 1}.xhtml`, blob: b(xhtml(c.title, c.body)) })),
  ]);
  return new Blob([zip], { type: 'application/epub+zip' });
}

// ---------------------------------------------------------------- FB2
export function fb2ToHtml(xml: string): { html: string; title: string } {
  const doc = parse(xml, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('invalid_xml');
  const title = doc.getElementsByTagName('book-title')[0]?.textContent?.trim() ?? '';
  const out: string[] = title ? [`<h1>${h(title)}</h1>`] : [];
  const walk = (el: Element, depth: number) => {
    for (const c of Array.from(el.children)) {
      const t = c.tagName;
      if (t === 'title') out.push(`<h${Math.min(depth + 1, 4)}>${h(c.textContent?.trim() ?? '')}</h${Math.min(depth + 1, 4)}>`);
      else if (t === 'p' || t === 'v') out.push(`<p>${h(c.textContent ?? '')}</p>`);
      else if (t === 'subtitle') out.push(`<h4>${h(c.textContent ?? '')}</h4>`);
      else if (t === 'empty-line') out.push('<p>&nbsp;</p>');
      else if (t === 'section') walk(c, depth + 1);
      else if (['epigraph', 'cite', 'poem', 'stanza', 'annotation'].includes(t)) walk(c, depth);
    }
  };
  for (const body of Array.from(doc.getElementsByTagName('body'))) walk(body, 1);
  if (out.length <= 1) throw new Error('invalid_xml');
  return { html: out.join('\n'), title };
}

// ---------------------------------------------------------------- PPTX / ODP
export async function pptxToHtml(buf: ArrayBuffer): Promise<string> {
  const files = await readZip(buf);
  const slides = Array.from(files.keys())
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .sort((a, b) => parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10));
  if (!slides.length) throw new Error('invalid_zip');
  const out: string[] = [];
  slides.forEach((k, i) => {
    const doc = parse(utf8(files.get(k)), 'text/xml');
    out.push(`<h2>Slide ${i + 1}</h2>`);
    for (const p of Array.from(doc.getElementsByTagName('a:p'))) {
      const text = Array.from(p.getElementsByTagName('a:t')).map((t) => t.textContent ?? '').join('');
      if (text.trim()) out.push(`<p>${h(text)}</p>`);
    }
  });
  return out.join('\n');
}

export async function odpToHtml(buf: ArrayBuffer): Promise<string> {
  const files = await readZip(buf);
  const xml = utf8(files.get('content.xml'));
  if (!xml) throw new Error('invalid_zip');
  const doc = parse(xml, 'text/xml');
  const out: string[] = [];
  Array.from(doc.getElementsByTagName('draw:page')).forEach((page, i) => {
    out.push(`<h2>Slide ${i + 1}</h2>`);
    for (const p of Array.from(page.getElementsByTagName('text:p'))) {
      const text = p.textContent ?? '';
      if (text.trim()) out.push(`<p>${h(text)}</p>`);
    }
  });
  if (!out.length) throw new Error('invalid_zip');
  return out.join('\n');
}
