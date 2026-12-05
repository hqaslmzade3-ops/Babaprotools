// DOCX reader: parses Office Open XML documents using the ZIP central directory
// stored with DEFLATE-compressed word/document.xml, inflating it with DecompressionStream.

export interface DocxContent {
  html: string;
  text: string;
}

interface ZipRecord {
  name: string;
  compressedSize: number;
  method: number;
  dataStart: number;
}

function listZipEntries(view: DataView, byteLen: number): ZipRecord[] {
  // scan for End of Central Directory
  let eocd = -1;
  for (let i = byteLen - 22; i >= Math.max(0, byteLen - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('invalid_zip');
  const entryCount = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true);
  const entries: ZipRecord[] = [];
  const dec = new TextDecoder();
  for (let i = 0; i < entryCount; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);
    const name = dec.decode(new Uint8Array(view.buffer, ptr + 46, nameLen));
    // find local header data offset
    const lhNameLen = view.getUint16(localOffset + 26, true);
    const lhExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
    entries.push({ name, compressedSize, method, dataStart });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

export async function readDocx(arrayBuffer: ArrayBuffer): Promise<DocxContent> {
  const view = new DataView(arrayBuffer);
  const entries = listZipEntries(view, arrayBuffer.byteLength);
  const docEntry = entries.find((e) => e.name === 'word/document.xml');
  if (!docEntry) throw new Error('docx_missing_document');
  let xmlBytes: Uint8Array;
  if (docEntry.method === 0) {
    xmlBytes = new Uint8Array(arrayBuffer, docEntry.dataStart, docEntry.compressedSize);
  } else {
    const compressed = new Uint8Array(arrayBuffer, docEntry.dataStart, docEntry.compressedSize);
    xmlBytes = await inflateRaw(compressed);
  }
  const xml = new TextDecoder().decode(xmlBytes);
  const dom = new DOMParser().parseFromString(xml, 'application/xml');
  const body = dom.getElementsByTagName('w:body')[0];
  if (!body) throw new Error('docx_invalid');

  const paras: string[] = [];
  for (const para of Array.from(body.getElementsByTagName('w:p'))) {
    const runs: string[] = [];
    for (const run of Array.from(para.getElementsByTagName('w:r'))) {
      let text = '';
      for (const t of Array.from(run.getElementsByTagName('w:t'))) text += t.textContent ?? '';
      text += '\t'.repeat(run.getElementsByTagName('w:tab').length);
      text += '\n'.repeat(run.getElementsByTagName('w:br').length);
      const bold = run.getElementsByTagName('w:b').length > 0;
      const italic = run.getElementsByTagName('w:i').length > 0;
      const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      runs.push(bold ? `<strong>${escaped}</strong>` : italic ? `<em>${escaped}</em>` : escaped);
    }
    const style = para.getElementsByTagName('w:pStyle')[0]?.getAttribute('w:val') ?? '';
    const headingMatch = style.match(/Heading(\d)/i);
    const content = runs.join('');
    if (headingMatch) paras.push(`<h${Math.min(6, Number(headingMatch[1]) + 0)}>${content}</h${Math.min(6, Number(headingMatch[1]))}>`);
    else if (content.trim()) paras.push(`<p>${content}</p>`);
  }
  const html = paras.join('\n');
  const text = html.replace(/<[^>]+>/g, (tag) => (tag.startsWith('</h') || tag === '</p>' ? '\n' : ''))
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n').trim();
  return { html, text };
}
