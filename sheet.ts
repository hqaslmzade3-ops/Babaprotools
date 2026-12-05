// XLSX / ODS reader and XLSX writer (no dependencies).
import { createZip } from './zip';
import { readZip, utf8 } from './zipread';

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const parseXml = (s: string) => new DOMParser().parseFromString(s, 'text/xml');

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/[^A-Z]/gi, '').toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

function colName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function serialToIso(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400000);
  const d = new Date(ms);
  const date = d.toISOString();
  return Number.isInteger(serial) ? date.slice(0, 10) : date.slice(0, 19).replace('T', ' ');
}

function isDateFormat(id: number, code?: string): boolean {
  if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return true;
  if (!code) return false;
  return /[ymdhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''));
}

function trim(rows: string[][]): string[][] {
  while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
  const width = rows.reduce((m, r) => {
    let w = r.length;
    while (w > 0 && r[w - 1] === '') w--;
    return Math.max(m, w);
  }, 0);
  return rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
}

export async function readXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const files = await readZip(buf);
  const wb = files.get('xl/workbook.xml');
  if (!wb) throw new Error('invalid_zip');
  const wbDoc = parseXml(utf8(wb));
  const first = wbDoc.getElementsByTagName('sheet')[0];
  const rid = first?.getAttribute('r:id');
  let target = 'worksheets/sheet1.xml';
  if (rid) {
    const rels = parseXml(utf8(files.get('xl/_rels/workbook.xml.rels')));
    for (const r of Array.from(rels.getElementsByTagName('Relationship'))) {
      if (r.getAttribute('Id') === rid) target = r.getAttribute('Target') ?? target;
    }
  }
  const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  const sheetXml = files.get(path) ?? files.get('xl/worksheets/sheet1.xml');
  if (!sheetXml) throw new Error('invalid_zip');

  const shared: string[] = [];
  const ss = files.get('xl/sharedStrings.xml');
  if (ss) {
    for (const si of Array.from(parseXml(utf8(ss)).getElementsByTagName('si'))) {
      let t = '';
      for (const n of Array.from(si.getElementsByTagName('t'))) {
        if (n.parentElement?.tagName !== 'rPh') t += n.textContent ?? '';
      }
      shared.push(t);
    }
  }

  const dateXf = new Set<number>();
  const st = files.get('xl/styles.xml');
  if (st) {
    const sd = parseXml(utf8(st));
    const custom = new Map<number, string>();
    for (const nf of Array.from(sd.getElementsByTagName('numFmt'))) custom.set(Number(nf.getAttribute('numFmtId')), nf.getAttribute('formatCode') ?? '');
    const xfs = sd.getElementsByTagName('cellXfs')[0];
    Array.from(xfs?.getElementsByTagName('xf') ?? []).forEach((xf, i) => {
      const id = Number(xf.getAttribute('numFmtId') ?? 0);
      if (isDateFormat(id, custom.get(id))) dateXf.add(i);
    });
  }

  const rows: string[][] = [];
  let rowNo = 0;
  for (const row of Array.from(parseXml(utf8(sheetXml)).getElementsByTagName('row'))) {
    rowNo = row.getAttribute('r') ? Number(row.getAttribute('r')) - 1 : rowNo;
    const cells: string[] = [];
    let colNo = 0;
    for (const c of Array.from(row.getElementsByTagName('c'))) {
      const ref = c.getAttribute('r');
      colNo = ref ? colIndex(ref) : colNo;
      const t = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      let val = '';
      if (t === 's') val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = Array.from(c.getElementsByTagName('t')).map((x) => x.textContent ?? '').join('');
      else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      else if (t === 'str' || t === 'e' || t === 'd') val = v;
      else if (v !== '' && dateXf.has(Number(c.getAttribute('s') ?? 0)) && Number.isFinite(Number(v))) val = serialToIso(Number(v));
      else val = v;
      cells[colNo] = val;
      colNo++;
    }
    rows[rowNo] = Array.from(cells, (x) => x ?? '');
    rowNo++;
  }
  return trim(Array.from(rows, (r) => r ?? []));
}

export async function readOds(buf: ArrayBuffer): Promise<string[][]> {
  const files = await readZip(buf);
  const xml = files.get('content.xml');
  if (!xml) throw new Error('invalid_zip');
  const table = parseXml(utf8(xml)).getElementsByTagName('table:table')[0];
  if (!table) throw new Error('invalid_zip');
  const rows: string[][] = [];
  for (const r of Array.from(table.getElementsByTagName('table:table-row'))) {
    const cells: string[] = [];
    for (const c of Array.from(r.children)) {
      if (c.tagName !== 'table:table-cell' && c.tagName !== 'table:covered-table-cell') continue;
      const type = c.getAttribute('office:value-type');
      let val = '';
      if (type === 'float' || type === 'percentage' || type === 'currency') val = c.getAttribute('office:value') ?? '';
      else if (type === 'date') val = c.getAttribute('office:date-value') ?? '';
      else if (type === 'boolean') val = (c.getAttribute('office:boolean-value') ?? '').toUpperCase();
      else val = Array.from(c.getElementsByTagName('text:p')).map((p) => p.textContent ?? '').join('\n');
      const rep = Math.min(Number(c.getAttribute('table:number-columns-repeated') ?? 1), val === '' ? 1 : 200);
      for (let i = 0; i < rep; i++) cells.push(val);
    }
    const rep = Math.min(Number(r.getAttribute('table:number-rows-repeated') ?? 1), cells.some((x) => x !== '') ? 500 : 1);
    for (let i = 0; i < rep; i++) rows.push(cells.slice());
  }
  return trim(rows);
}

const NUM = /^-?(0|[1-9]\d{0,14})(\.\d+)?$/;

export async function writeXlsx(rows: string[][], header = true): Promise<Blob> {
  const widths: number[] = [];
  rows.forEach((r) => r.forEach((c, i) => (widths[i] = Math.min(60, Math.max(widths[i] ?? 8, String(c).length + 2)))));
  const sheetRows = rows
    .map((r, ri) => {
      const cells = r
        .map((c, ci) => {
          const ref = `${colName(ci)}${ri + 1}`;
          const s = header && ri === 0 ? ' s="1"' : '';
          if (c === '' || c === null || c === undefined) return '';
          const str = String(c);
          if (!(header && ri === 0) && NUM.test(str)) return `<c r="${ref}"${s}><v>${str}</v></c>`;
          return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(str)}</t></is></c>`;
        })
        .join('');
      return `<row r="${ri + 1}">${cells}</row>`;
    })
    .join('');
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const sheet =
    XML +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    (header ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '') +
    (cols ? `<cols>${cols}</cols>` : '') +
    `<sheetData>${sheetRows}</sheetData></worksheet>`;
  const styles =
    XML +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>';
  const wb =
    XML +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const wbRels =
    XML +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  const rels =
    XML +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  const types =
    XML +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
  const b = (s: string) => new Blob([s], { type: 'text/xml' });
  const zip = await createZip([
    { name: '[Content_Types].xml', blob: b(types) },
    { name: '_rels/.rels', blob: b(rels) },
    { name: 'xl/workbook.xml', blob: b(wb) },
    { name: 'xl/_rels/workbook.xml.rels', blob: b(wbRels) },
    { name: 'xl/styles.xml', blob: b(styles) },
    { name: 'xl/worksheets/sheet1.xml', blob: b(sheet) },
  ]);
  return new Blob([zip], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export async function writeOds(rows: string[][]): Promise<Blob> {
  const num = (c: string) => /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(c);
  const body = rows
    .map(
      (r, ri) =>
        '<table:table-row>' +
        r
          .map((c) =>
            c === ''
              ? '<table:table-cell/>'
              : ri > 0 && num(c)
                ? `<table:table-cell office:value-type="float" office:value="${c}"><text:p>${esc(c)}</text:p></table:table-cell>`
                : `<table:table-cell office:value-type="string"><text:p>${esc(c)}</text:p></table:table-cell>`,
          )
          .join('') +
        '</table:table-row>',
    )
    .join('');
  const ns =
    'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  const content = `${XML}<office:document-content ${ns} office:version="1.2"><office:body><office:spreadsheet><table:table table:name="Sheet1">${body}</table:table></office:spreadsheet></office:body></office:document-content>`;
  const manifest = `${XML}<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`;
  const zip = await createZip([
    { name: 'mimetype', blob: new Blob(['application/vnd.oasis.opendocument.spreadsheet']), store: true },
    { name: 'META-INF/manifest.xml', blob: new Blob([manifest]) },
    { name: 'content.xml', blob: new Blob([content]) },
  ]);
  return new Blob([zip], { type: 'application/vnd.oasis.opendocument.spreadsheet' });
}

export function toSql(rows: string[][], table: string): string {
  const [head, ...data] = rows;
  const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const types = head.map((_, ci) => {
    const col = data.map((r) => r[ci] ?? '').filter((v) => v !== '');
    if (col.length && col.every((v) => /^-?(0|[1-9]\d{0,14})$/.test(v))) return 'INTEGER';
    if (col.length && col.every((v) => /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v))) return 'REAL';
    if (col.length && col.every((v) => v === 'true' || v === 'false')) return 'BOOLEAN';
    return 'TEXT';
  });
  const val = (v: string, t: string) => (v === '' ? 'NULL' : t === 'TEXT' ? `'${v.replace(/'/g, "''")}'` : v);
  const out = [`CREATE TABLE ${ident(table)} (\n${head.map((h, i) => `  ${ident(h)} ${types[i]}`).join(',\n')}\n);`];
  for (let i = 0; i < data.length; i += 500) {
    out.push(
      `INSERT INTO ${ident(table)} (${head.map(ident).join(', ')}) VALUES\n` +
        data.slice(i, i + 500).map((r) => `  (${head.map((_, ci) => val(r[ci] ?? '', types[ci])).join(', ')})`).join(',\n') +
        ';',
    );
  }
  return out.join('\n\n') + '\n';
}
