/* Unit tests for the conversion engines (run with `npm test`). */
import { check, done } from './_dom.mts';
import {
  decodeText, detectDelimiter, parseData, serializeData, mdToHtml, htmlToMd, htmlToPlain, parseCues, serializeCues, toCsv, sanitizeHtml,
} from '../src/lib/text_engine';
import { encodeBmp, encodeTiff, encodeTga, encodePpm, encodeAiff, encodeAu, buildIco, buildIcns, buildPdf, glbToGltf, gltfToGlb } from '../src/lib/encoders';
import { encodeFlac } from '../src/lib/flac';
import { encodeGifImage, encodeGifFrames, buildPalette, buildLut, indexFrame } from '../src/lib/gif_anim';
import { createZip, uniqueNames } from '../src/lib/zip';
import { readZip, utf8 } from '../src/lib/zipread';
import { readTar, writeTar, gzip, gunzip, isTar } from '../src/lib/archive';
import { parseObj, parseStl, parsePly, toObj, toStl, toPly } from '../src/lib/mesh';
import { meshToGlb, splitGlb, meshFromGltf, buffersOf } from '../src/lib/gltf_mesh';
import { parseGeoJson, toKml, parseKml, toGpx, parseGpx, toGeoJson, csvToFeatures, featuresToCsvRows } from '../src/lib/gis';
import { writeXlsx, readXlsx, writeOds, readOds, toSql } from '../src/lib/sheet';
import { blocksToDocx, blocksToOdt, blocksToRtf, odtToHtml } from '../src/lib/office';
import { blocksToEpub, epubToHtml, rtfToHtml, fb2ToHtml } from '../src/lib/ebook';
import { htmlToBlocks, textToBlocks } from '../src/lib/blocks';
import { sfntToWoff, woffToSfnt, sfntToEot, eotToSfnt } from '../src/lib/font';
import { bytesToPgHex, pgHexToBytes } from '../src/lib/conversionHistory';
import { CONVERSIONS, isSupported, getConversionSpec } from '../src/data/conversions';
import { POPULAR_PAIRS } from '../src/data/popular';

const enc = (s: string) => new TextEncoder().encode(s);

// ---- text decoding
check('utf8 bom', decodeText(Uint8Array.from([0xef, 0xbb, 0xbf, 0x41]).buffer) === 'A');
check('cp1254 turkish', decodeText(Uint8Array.from([0xc7, 0x61, 0x6c, 0xfd, 0xfe, 0x6b, 0x61, 0x6e]).buffer) === 'Çalışkan');
check('cp1251 cyrillic', decodeText(Uint8Array.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]).buffer) === 'Привет');
check('utf8 az', decodeText(enc('Əli şəhər').buffer as ArrayBuffer) === 'Əli şəhər');

// ---- CSV / data
check('delim ;', detectDelimiter('a;b;c\n1;2;3\n') === ';');
check('delim tab', detectDelimiter('a\tb\n1\t2\n') === '\t');
check('delim comma quoted', detectDelimiter('a,b\n"x;y",2\n') === ',');
const semi = parseData('ad;yaş\nƏli;30\n', 'csv') as Record<string, unknown>[];
check('csv semicolon', semi[0]['yaş'] === 30 && semi[0].ad === 'Əli', JSON.stringify(semi));
check('csv keeps leading zero', (parseData('p\n0501\n', 'csv') as Record<string, unknown>[])[0].p === '0501');
check('csv keeps 30.50', (parseData('p\n30.50\n', 'csv') as Record<string, unknown>[])[0].p === '30.50');
check('csv quotes', (parseData('a,b\r\n1,"x,""y"""\r\n', 'csv') as Record<string, unknown>[])[0].b === 'x,"y"');
check('toCsv nested', toCsv([{ a: { b: 1 } }], ',').includes('{""b"":1}'));
const y = parseData('# c\nname: "A: B"\nitems:\n  - a\n  - b: 1\nflow: [1, 2]\nmulti: |\n  l1\n  l2\n', 'yaml') as Record<string, unknown>;
check('yaml rich', y.name === 'A: B' && (y.items as unknown[]).length === 2 && (y.flow as number[])[1] === 2 && y.multi === 'l1\nl2\n', JSON.stringify(y));
const t = parseData('title="T"\n[[p]]\nn="A"\n[[p]]\nn="B"\narr=[1,2]\n', 'toml') as Record<string, unknown>;
check('toml array of tables', Array.isArray(t.p) && (t.p as unknown[]).length === 2, JSON.stringify(t));
check('toml roundtrip', (parseData(serializeData(t, 'toml'), 'toml') as Record<string, unknown>).title === 'T');
check('yaml roundtrip', JSON.stringify(parseData(serializeData(y, 'yaml'), 'yaml')) === JSON.stringify(y));
const x = parseData('<r a="1"><i>x</i><i>y</i></r>', 'xml') as Record<string, unknown>;
check('xml attrs+arrays', x['@a'] === '1' && (x.i as string[]).length === 2, JSON.stringify(x));
check('xml roundtrip', JSON.stringify(parseData(serializeData(x, 'xml'), 'xml')) === JSON.stringify(x));
let bad = false;
try { parseData('<a><b></a>', 'xml'); } catch { bad = true; }
check('xml error', bad);
check('json ndjson fallback', (parseData('{"a":1}\n{"a":2}', 'json') as unknown[]).length === 2);

// ---- markdown / html
const md = mdToHtml('# H\n\n1. one\n2. two\n\n![i](x.png)\n\n[x](javascript:alert(1))\n\n<script>alert(1)</script>\n\n| a | b |\n|---|---|\n| 1 | 2 |\n');
check('md ordered list', md.includes('<ol>'));
check('md image', md.includes('<img'));
check('md no js link', !/javascript:/i.test(md));
check('md no script', !md.includes('<script'));
check('md table', md.includes('<table'));
check('sanitize onclick', !sanitizeHtml('<a href="https://x" onclick="e()">x</a>').includes('onclick'));
check('html->md', htmlToMd('<h1>T</h1><ul><li>a</li></ul><p><b>b</b></p>').includes('# T'));
check('html->txt newlines', htmlToPlain('<p>a</p><p>b</p>').trim() === 'a\n\nb');

// ---- subtitles
const srt = '1\n00:00:01,000 --> 00:00:02,500\nSalam\n42\n\n2\n00:00:03,000 --> 00:00:04,000\nİkinci\n';
const cues = parseCues(srt, 'srt');
check('srt keeps numeric text line', cues[0].text === 'Salam\n42', JSON.stringify(cues));
check('srt->vtt', serializeCues(cues, 'vtt').includes('00:00:01.000 --> 00:00:02.500'));
check('ms rounding', serializeCues([{ start: 1.9996, end: 2, text: 'x' }], 'srt').includes('00:00:02,000'));
const ass = serializeCues(cues, 'ass');
check('ass roundtrip', parseCues(ass, 'ass').length === 2 && parseCues(ass, 'ass')[0].text === 'Salam\n42');
const sbv = serializeCues(cues, 'sbv');
check('sbv roundtrip', parseCues(sbv, 'sbv')[1].text === 'İkinci');
check('vtt note skipped', parseCues('WEBVTT\n\nNOTE hi\n\n00:01.000 --> 00:02.000\nA\n', 'vtt').length === 1);

// ---- binary encoders
const px = new Uint8ClampedArray(16 * 8 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 7) & 255));
check('bmp header', encodeBmp(px, 16, 8)[0] === 0x42);
check('tiff header', encodeTiff(px, 16, 8)[0] === 0x49 && encodeTiff(px, 16, 8).length > 16 * 8 * 4);
check('tga size', encodeTga(px, 16, 8).length === 18 + 16 * 8 * 4);
check('ppm header', new TextDecoder().decode(encodePpm(px, 16, 8).subarray(0, 2)) === 'P6');
check('gif header', new TextDecoder().decode(encodeGifImage(px, 16, 8).subarray(0, 6)) === 'GIF89a');
const pal = buildPalette(Uint8Array.from([0, 0, 0, 255, 255, 255, 255, 0, 0]));
check('gif anim frames', encodeGifFrames([{ idx: indexFrame(px, 16, 8, pal, buildLut(pal)), delay: 5 }, { idx: indexFrame(px, 16, 8, pal, buildLut(pal)), delay: 5 }], 16, 8, pal)[800] !== undefined);
check('aiff form', new TextDecoder().decode(encodeAiff([new Float32Array(10)], 44100).subarray(0, 4)) === 'FORM');
check('au magic', new TextDecoder().decode(encodeAu([new Float32Array(10)], 8000).subarray(0, 4)) === '.snd');
check('ico count', buildIco([{ size: 16, png: Uint8Array.of(1, 2) }, { size: 32, png: Uint8Array.of(3) }])[4] === 2);
check('icns magic', new TextDecoder().decode(buildIcns([{ type: 'icp4', png: Uint8Array.of(1) }]).subarray(0, 4)) === 'icns');
const pdf = buildPdf([{ jpeg: Uint8Array.of(0xff, 0xd8), w: 1, h: 1, wPt: 10, hPt: 10 }]);
check('pdf structure', new TextDecoder().decode(pdf).startsWith('%PDF-1.4') && new TextDecoder().decode(pdf).includes('startxref'));
const flac = encodeFlac([new Float32Array(10000).map((_, i) => Math.sin(i / 20))], 44100);
check('flac magic', new TextDecoder().decode(flac.subarray(0, 4)) === 'fLaC' && flac.length < 10000 * 2);

// ---- zip / tar
const zip = await createZip([{ name: 'a.txt', blob: new Blob(['hello hello hello hello hello hello hello hello hello hello hello hello hello hello hello hello hello']) }, { name: 'a.txt', blob: new Blob(['x']) }], { dedupe: true });
const files = await readZip(await zip.arrayBuffer());
check('zip dedupe', files.has('a.txt') && files.has('a (2).txt'));
check('zip deflate roundtrip', utf8(files.get('a.txt')).startsWith('hello'));
check('uniqueNames', JSON.stringify(uniqueNames(['a.png', 'A.png', 'b'])) === '["a.png","A (2).png","b"]');
const tar = writeTar([{ name: 'dir/' + 'x'.repeat(120) + '.txt', data: enc('data') }, { name: 'b.txt', data: enc('bb') }]);
const back = readTar(tar);
check('tar long names', back.length === 2 && back[0].name.length > 100 && utf8(back[1].data) === 'bb' && isTar(tar));
check('gzip roundtrip', utf8(await gunzip(await gzip(enc('gz')))) === 'gz');

// ---- meshes
const objText = 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3 4\n';
const mesh = parseObj(objText);
check('obj quad -> 2 tris', mesh.tri.length === 6);
check('obj->stl->obj', parseStl(toStl(mesh).buffer as ArrayBuffer).tri.length === 6);
check('obj->ply->obj', parsePly(toPly(mesh).buffer as ArrayBuffer).pos.length === 12);
check('obj text', toObj(mesh).includes('f 1 2 3'));
const glb = meshToGlb(mesh);
const { json, bin } = splitGlb(glb.buffer as ArrayBuffer);
check('glb roundtrip', meshFromGltf(json, buffersOf(json, bin)).tri.length === 6);
check('glb<->gltf', splitGlb(gltfToGlb(glbToGltf(glb.slice().buffer as ArrayBuffer)).slice().buffer as ArrayBuffer).json.meshes!.length === 1);

// ---- GIS
const gj = JSON.stringify({ type: 'FeatureCollection', features: [
  { type: 'Feature', properties: { name: 'P' }, geometry: { type: 'Point', coordinates: [49.8, 40.4] } },
  { type: 'Feature', properties: { name: 'L' }, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1, 5]] } },
  { type: 'Feature', properties: { name: 'A' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } }] });
const feats = parseGeoJson(gj);
check('kml roundtrip', parseKml(toKml(feats)).length === 3 && parseKml(toKml(feats))[1].geometry!.type === 'LineString');
check('gpx roundtrip', parseGpx(toGpx(feats)).length === 3);
check('geojson out', JSON.parse(toGeoJson(feats)).features.length === 3);
check('csv->gis', csvToFeatures([{ name: 'a', lat: '40.4', lon: '49.8' }])[0].geometry!.type === 'Point');
check('gis->csv', featuresToCsvRows(feats).length === 1 + 2 + 4);

// ---- spreadsheets
const rows = [['Ad', 'Yaş', 'Not'], ['Əli', '30', 'a<b'], ['Vəli', '0501', '']];
const xl = await readXlsx(await (await writeXlsx(rows)).arrayBuffer());
check('xlsx roundtrip', JSON.stringify(xl) === JSON.stringify(rows), JSON.stringify(xl));
const od = await readOds(await (await writeOds(rows)).arrayBuffer());
check('ods roundtrip', JSON.stringify(od) === JSON.stringify(rows), JSON.stringify(od));
check('sql', toSql(rows, 't').includes('CREATE TABLE "t"') && toSql(rows, 't').includes("'Əli'"));

// ---- documents
const blocks = htmlToBlocks('<h1>Başlık</h1><p>Mətn ə ş ı</p><ul><li>bir</li></ul>');
check('odt roundtrip', (await odtToHtml(await (await blocksToOdt(blocks)).arrayBuffer())).includes('Mətn ə ş ı'));
check('docx zip', Array.from((await readZip(await (await blocksToDocx(blocks)).arrayBuffer())).keys()).includes('word/document.xml'));
check('rtf', blocksToRtf(blocks).includes('\\u'));
check('rtf read', rtfToHtml('{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}Hello \\u351?x\\par Second\\par}').includes('Hello şx'));
const epub = await blocksToEpub(textToBlocks('Salam\nDünya'), 'Kitab');
check('epub roundtrip', (await epubToHtml(await epub.arrayBuffer())).html.includes('Dünya'));
check('fb2', fb2ToHtml('<FictionBook><description><title-info><book-title>T</book-title></title-info></description><body><section><title><p>H</p></title><p>text</p></section></body></FictionBook>').html.includes('text'));

// ---- fonts (minimal fake sfnt with two tables)
const sfnt = new Uint8Array(12 + 32 + 16);
const dv = new DataView(sfnt.buffer);
dv.setUint32(0, 0x00010000);
dv.setUint16(4, 2);
['head', 'maxp'].forEach((tag, i) => {
  for (let k = 0; k < 4; k++) sfnt[12 + i * 16 + k] = tag.charCodeAt(k);
  dv.setUint32(12 + i * 16 + 8, 44 + i * 8);
  dv.setUint32(12 + i * 16 + 12, 8);
});
sfnt.set([1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 9, 9, 9, 9, 9], 44);
const woff = await sfntToWoff(sfnt.slice().buffer as ArrayBuffer);
check('woff roundtrip', JSON.stringify(Array.from((await woffToSfnt(woff.slice().buffer as ArrayBuffer)).subarray(44))) === JSON.stringify(Array.from(sfnt.subarray(44))));
check('eot roundtrip', JSON.stringify(Array.from(eotToSfnt(sfntToEot(sfnt).slice().buffer as ArrayBuffer))) === JSON.stringify(Array.from(sfnt)));

// ---- history (bytea hex)
check('pg hex', JSON.stringify(Array.from(pgHexToBytes(bytesToPgHex(Uint8Array.of(0, 15, 255))))) === '[0,15,255]' && bytesToPgHex(Uint8Array.of(137, 80)) === '\\x8950');

// ---- conversion table
const engines = new Set(['image', 'audio', 'media', 'document', 'subtitle', 'pdf', 'pdfimg', 'docimg', 'doc2', 'data', 'font', 'gis', 'mesh', 'model', 'archive', 'cad']);
check('all engines known', CONVERSIONS.every((c) => engines.has(c.engine)), CONVERSIONS.find((c) => !engines.has(c.engine))?.engine);
check('popular pairs derived', POPULAR_PAIRS.every((p) => p.supported === isSupported(p.from, p.to)));
for (const [a, b] of [['png', 'jpg'], ['pdf', 'jpg'], ['pdf', 'png'], ['pdf', 'docx'], ['pdf', 'txt'], ['mp3', 'mp4'], ['mp4', 'mp3'], ['mp4', 'gif'], ['gif', 'mp4'], ['docx', 'pdf'], ['xlsx', 'csv'], ['csv', 'xlsx'], ['svg', 'png'], ['tiff', 'png'], ['epub', 'pdf'], ['glb', 'obj'], ['obj', 'glb'], ['ttf', 'woff'], ['zip', 'tar'], ['ass', 'srt'], ['csv', 'geojson'], ['json', 'sql'], ['png', 'icns'], ['mp4', 'jpg'], ['wav', 'flac'], ['aiff', 'mp3']]) {
  check(`supported ${a}->${b}`, isSupported(a, b));
}
check('no same-format pair', CONVERSIONS.every((c) => c.from !== c.to));
check('spec lookup', getConversionSpec('PNG', 'JPG')?.engine === 'image');
check('pdf->pdf unsupported', !isSupported('pdf', 'pdf') && !isSupported('png', 'png'));
check('ttf->otf unsupported', !isSupported('ttf', 'otf'));
console.log(`pairs: ${CONVERSIONS.length}`);
done('conversions');
