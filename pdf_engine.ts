// PDF reading (pdfjs, inline worker): page rendering and text -> document blocks.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import PdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&inline';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Block } from './blocks';

let ready = false;

export async function openPdf(file: File): Promise<PDFDocumentProxy> {
  if (!ready) {
    pdfjs.GlobalWorkerOptions.workerPort = new PdfWorker();
    ready = true;
  }
  const data = new Uint8Array(await file.arrayBuffer());
  try {
    return await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  } catch (e) {
    if ((e as { name?: string }).name === 'PasswordException') throw new Error('pdf_password');
    throw new Error('pdf_invalid');
  }
}

export async function renderPage(doc: PDFDocumentProxy, n: number, dpi = 150): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(dpi / 72, 7000 / Math.max(base.width, base.height));
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(vp.width));
  canvas.height = Math.max(1, Math.ceil(vp.height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas_unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  page.cleanup();
  return canvas;
}

interface Line {
  text: string;
  size: number;
  y: number;
  page: number;
}

interface TextItemLike {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

export async function pdfBlocks(doc: PDFDocumentProxy, onProgress?: (p: number) => void): Promise<Block[]> {
  const lines: Line[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items = (content.items as unknown[]).filter((i): i is TextItemLike => typeof (i as TextItemLike).str === 'string' && (i as TextItemLike).str !== '');
    items.sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);
    let row: TextItemLike[] = [];
    const flushRow = () => {
      if (!row.length) return;
      row.sort((a, b) => a.transform[4] - b.transform[4]);
      const size = Math.max(...row.map((i) => Math.abs(i.transform[3]) || i.height));
      let text = '';
      let end = -1e9;
      for (const it of row) {
        const gap = it.transform[4] - end;
        if (text && gap > size * 1.5) text += '   ';
        else if (text && gap > size * 0.15 && !text.endsWith(' ') && !it.str.startsWith(' ')) text += ' ';
        text += it.str;
        end = it.transform[4] + it.width;
      }
      if (text.trim()) lines.push({ text: text.trim(), size, y: row[0].transform[5], page: p });
      row = [];
    };
    for (const it of items) {
      if (row.length && Math.abs(it.transform[5] - row[0].transform[5]) > (Math.abs(it.transform[3]) || it.height) * 0.5) flushRow();
      row.push(it);
    }
    flushRow();
    page.cleanup();
    onProgress?.(10 + (p / doc.numPages) * 50);
  }
  if (lines.reduce((n, l) => n + l.text.length, 0) < 5) throw new Error('pdf_no_text');
  // body font size = size covering most characters
  const weight = new Map<number, number>();
  for (const l of lines) weight.set(Math.round(l.size), (weight.get(Math.round(l.size)) ?? 0) + l.text.length);
  const body = Array.from(weight.entries()).sort((a, b) => b[1] - a[1])[0][0] || 12;

  const blocks: Block[] = [];
  let cur: { text: string; size: number; kind: 'p' | 'h' | 'li' } | null = null;
  let prev: Line | null = null;
  const push = () => {
    if (!cur) return;
    if (cur.kind === 'h') {
      const r = cur.size / body;
      blocks.push({ text: cur.text, size: r >= 1.8 ? 46 : r >= 1.5 ? 38 : 32, bold: true, mono: false, indent: 0, gap: 26 });
    } else if (cur.kind === 'li') blocks.push({ text: '•  ' + cur.text, size: 28, bold: false, mono: false, indent: 24, gap: 8 });
    else blocks.push({ text: cur.text, size: 28, bold: false, mono: false, indent: 0, gap: 14 });
    cur = null;
  };
  for (const l of lines) {
    const heading = l.size >= body * 1.25 && l.text.length < 200;
    const bullet = /^([•·▪◦●\-–*]|\d{1,3}[.)])\s+/.test(l.text);
    const gap = prev && prev.page === l.page ? prev.y - l.y : Infinity;
    const cont = cur && !heading && !bullet && cur.kind !== 'h' && gap <= l.size * 1.7 && !(cur.kind === 'li' && gap > l.size * 1.4);
    if (cont && cur) {
      cur.text = cur.text.endsWith('-') && /^[a-zçğıöşüəа-я]/.test(l.text) ? cur.text.slice(0, -1) + l.text : `${cur.text} ${l.text}`;
    } else {
      push();
      cur = { text: bullet ? l.text.replace(/^([•·▪◦●\-–*]|\d{1,3}[.)])\s+/, '') : l.text, size: l.size, kind: heading ? 'h' : bullet ? 'li' : 'p' };
    }
    prev = l;
  }
  push();
  return blocks;
}
