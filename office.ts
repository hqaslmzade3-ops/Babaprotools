// Writers for DOCX / ODT / RTF and an ODT reader.
import { createZip } from './zip';
import { readZip, utf8 } from './zipread';
import type { Block } from './blocks';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const blob = (s: string) => new Blob([s], { type: 'text/xml' });
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// ---------------------------------------------------------------- DOCX
export async function blocksToDocx(blocks: Block[]): Promise<Blob> {
  const paras = blocks
    .map((b) => {
      const sz = Math.max(16, Math.round(b.size * 0.8));
      const font = b.mono ? '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>' : '';
      const ind = b.indent ? `<w:ind w:left="${b.indent * 8}"/>` : '';
      return (
        `<w:p><w:pPr><w:spacing w:before="${b.gap * 8}" w:after="0"/>${ind}</w:pPr>` +
        `<w:r><w:rPr>${font}${b.bold ? '<w:b/>' : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>` +
        `<w:t xml:space="preserve">${esc(b.text)}</w:t></w:r></w:p>`
      );
    })
    .join('');
  const doc =
    XML +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    paras +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>';
  const styles =
    XML +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>';
  const types =
    XML +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>';
  const rels =
    XML +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
  const docRels =
    XML +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  const zip = await createZip([
    { name: '[Content_Types].xml', blob: blob(types) },
    { name: '_rels/.rels', blob: blob(rels) },
    { name: 'word/document.xml', blob: blob(doc) },
    { name: 'word/styles.xml', blob: blob(styles) },
    { name: 'word/_rels/document.xml.rels', blob: blob(docRels) },
  ]);
  return new Blob([zip], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

// ---------------------------------------------------------------- RTF
function rtfEscape(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === '\\') out += '\\\\';
    else if (ch === '{') out += '\\{';
    else if (ch === '}') out += '\\}';
    else if (ch === '\n') out += '\\line ';
    else if (c < 128) out += ch;
    else if (c > 0xffff) {
      const hi = 0xd800 + ((c - 0x10000) >> 10);
      const lo = 0xdc00 + ((c - 0x10000) & 0x3ff);
      out += `\\u${hi - 65536}?\\u${lo - 65536}?`;
    } else out += `\\u${c > 32767 ? c - 65536 : c}?`;
  }
  return out;
}

export function blocksToRtf(blocks: Block[]): string {
  let out = '{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1{\\fonttbl{\\f0\\fswiss Arial;}{\\f1\\fmodern Courier New;}}\\viewkind4\n';
  for (const b of blocks) {
    out +=
      `\\pard\\sb${b.gap * 8}\\li${b.indent * 8}\\f${b.mono ? 1 : 0}\\fs${Math.round(b.size * 0.8)} ` +
      `${b.bold ? '\\b ' : ''}${rtfEscape(b.text)}${b.bold ? '\\b0' : ''}\\par\n`;
  }
  return out + '}';
}

// ---------------------------------------------------------------- ODT
export async function blocksToOdt(blocks: Block[]): Promise<Blob> {
  const styleNames = new Map<string, string>();
  let styleXml = '';
  const styleFor = (b: Block) => {
    const key = `${b.size}|${b.bold}|${b.mono}|${b.indent}|${b.gap}`;
    let name = styleNames.get(key);
    if (!name) {
      name = `P${styleNames.size + 1}`;
      styleNames.set(key, name);
      const pt = (b.size * 0.4).toFixed(1);
      styleXml +=
        `<style:style style:name="${name}" style:family="paragraph"><style:paragraph-properties fo:margin-top="${(b.gap * 0.0033).toFixed(3)}in" fo:margin-bottom="0in" fo:margin-left="${(b.indent * 0.0033).toFixed(3)}in"/>` +
        `<style:text-properties fo:font-size="${pt}pt"${b.bold ? ' fo:font-weight="bold"' : ''}${b.mono ? ' style:font-name="Courier New"' : ''}/></style:style>`;
    }
    return name;
  };
  const body = blocks.map((b) => `<text:p text:style-name="${styleFor(b)}">${esc(b.text).replace(/\n/g, '<text:line-break/>')}</text:p>`).join('');
  const ns =
    'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
  const content =
    XML +
    `<office:document-content ${ns} office:version="1.2"><office:font-face-decls><style:font-face style:name="Courier New" svg:font-family="'Courier New'" style:font-family-generic="modern"/></office:font-face-decls><office:automatic-styles>${styleXml}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  const manifest =
    XML +
    '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>';
  const zip = await createZip([
    { name: 'mimetype', blob: new Blob(['application/vnd.oasis.opendocument.text']) },
    { name: 'META-INF/manifest.xml', blob: blob(manifest) },
    { name: 'content.xml', blob: blob(content) },
  ]);
  return new Blob([zip], { type: 'application/vnd.oasis.opendocument.text' });
}

// ---------------------------------------------------------------- ODT reader
function odfText(el: Element): string {
  let s = '';
  el.childNodes.forEach((n) => {
    if (n.nodeType === 3) s += n.textContent ?? '';
    else if (n.nodeType === 1) {
      const e = n as Element;
      if (e.tagName === 'text:s') s += ' '.repeat(Number(e.getAttribute('text:c') ?? 1));
      else if (e.tagName === 'text:tab') s += '\t';
      else if (e.tagName === 'text:line-break') s += '\n';
      else s += odfText(e);
    }
  });
  return s;
}

const h = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function odtToHtml(buf: ArrayBuffer): Promise<string> {
  const files = await readZip(buf);
  const xml = utf8(files.get('content.xml'));
  if (!xml) throw new Error('invalid_zip');
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const out: string[] = [];
  const walk = (el: Element) => {
    for (const c of Array.from(el.children)) {
      const t = c.tagName;
      if (t === 'text:h') out.push(`<h${Math.min(6, Number(c.getAttribute('text:outline-level') ?? 1))}>${h(odfText(c))}</h${Math.min(6, Number(c.getAttribute('text:outline-level') ?? 1))}>`);
      else if (t === 'text:p') out.push(`<p>${h(odfText(c)).replace(/\n/g, '<br>')}</p>`);
      else if (t === 'text:list-item') out.push(`<li>${h(odfText(c))}</li>`);
      else if (t === 'table:table-row') out.push(`<tr>${Array.from(c.children).map((x) => `<td>${h(odfText(x))}</td>`).join('')}</tr>`);
      else walk(c);
    }
  };
  const text = doc.getElementsByTagName('office:text')[0];
  if (!text) throw new Error('invalid_zip');
  walk(text);
  return out.join('\n');
}
