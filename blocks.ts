// Shared "document blocks" model: HTML / Markdown / TXT / DOCX / ODT -> blocks -> PDF / DOCX / ODT / RTF.

export interface Block {
  text: string;
  size: number;
  bold: boolean;
  mono: boolean;
  indent: number;
  gap: number;
}

export function htmlToBlocks(html: string): Block[] {
  const dom = new DOMParser().parseFromString(html, 'text/html');
  const out: Block[] = [];
  const push = (text: string, o: Partial<Block> = {}) => {
    const t = text.replace(/[ \t\r\f\v]+/g, ' ').trim();
    if (t) out.push({ text: t, size: 28, bold: false, mono: false, indent: 0, gap: 14, ...o });
  };
  const walk = (el: Element, indent: number) => {
    for (const c of Array.from(el.children)) {
      const tag = c.tagName;
      if (/^H[1-6]$/.test(tag)) push(c.textContent ?? '', { size: [46, 38, 34, 31, 29, 28][Number(tag[1]) - 1], bold: true, gap: 26 });
      else if (tag === 'P') push(c.textContent ?? '');
      else if (tag === 'PRE') {
        for (const line of (c.textContent ?? '').split('\n')) {
          if (line.trim()) out.push({ text: line, size: 24, bold: false, mono: true, indent: indent + 20, gap: 2 });
        }
      } else if (tag === 'LI') push('•  ' + (c.textContent ?? ''), { indent: indent + 24, gap: 8 });
      else if (tag === 'TR') push(Array.from(c.children).map((x) => x.textContent?.trim()).join('   |   '), { gap: 8 });
      else if (tag === 'BLOCKQUOTE') push(c.textContent ?? '', { indent: indent + 36 });
      else if (['UL', 'OL', 'TABLE', 'TBODY', 'THEAD'].includes(tag)) walk(c, indent);
      else if (c.children.length) walk(c, indent);
      else push(c.textContent ?? '');
    }
  };
  walk(dom.body, 0);
  if (!out.length) push(dom.body.textContent ?? '');
  return out;
}

export function textToBlocks(text: string): Block[] {
  return text.split(/\r?\n/).map((l) => ({
    text: l.trim() ? l : ' ',
    size: 26,
    bold: false,
    mono: false,
    indent: 0,
    gap: l.trim() ? 4 : 10,
  }));
}

export const blocksToText = (blocks: Block[]): string => blocks.map((b) => b.text).join('\n');

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Blocks -> simple semantic HTML (headings from size/weight, lists from bullets, code from mono). */
export function blocksToHtml(blocks: Block[]): string {
  const out: string[] = [];
  let inList = false;
  for (const b of blocks) {
    const isLi = b.text.startsWith('•');
    if (inList && !isLi) {
      out.push('</ul>');
      inList = false;
    }
    if (isLi) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${esc(b.text.replace(/^•\s*/, ''))}</li>`);
    } else if (b.bold && b.size >= 30) {
      const lvl = b.size >= 44 ? 1 : b.size >= 34 ? 2 : 3;
      out.push(`<h${lvl}>${esc(b.text)}</h${lvl}>`);
    } else if (b.mono) out.push(`<pre>${esc(b.text)}</pre>`);
    else if (b.text.trim()) out.push(`<p>${esc(b.text)}</p>`);
  }
  if (inList) out.push('</ul>');
  return out.join('\n');
}
