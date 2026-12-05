import { FORMATS } from './formats';
import type { FormatCategory } from './formats';

export interface ConversionSpec {
  from: string;
  to: string;
  engine: string;
}

export const CONVERSIONS: ConversionSpec[] = [];

const set = (s: string) => new Set(s.split(' '));
const imageInputs = set('png jpg jpeg jfif webp gif bmp avif svg ico tiff tif tga ppm pgm pbm pnm heic heif psd dwg dxf');
const imageOutputs = set('png jpg jpeg webp ico icns bmp gif tiff tif tga ppm pdf');
const stillTargets = set('png jpg jpeg webp bmp tiff tif tga ppm');
const audioInputs = set('mp3 wav ogg flac aac m4a opus');
const pcmInputs = set('aiff aif au');
const audioEngineTargets = set('wav mp3 flac aiff au');
const videoInputs = set('mp4 mov webm m4v mkv ogv 3gp');
const videoOutputs = set('mp4 webm');
const docInputs = set('docx odt rtf epub fb2 pptx odp md html htm txt');
const docOutputs = set('docx odt rtf epub txt html md');
const pageImages = set('png jpg jpeg webp');
const oldDocPairs = set('docx>txt docx>html docx>md md>html md>txt html>txt html>md txt>html txt>md');
const oldDataPairs = set(
  'xml>json json>ndjson ndjson>json csv>json csv>tsv tsv>csv tsv>json json>csv yaml>json yml>json yaml>toml yml>toml json>yaml json>toml toml>json toml>yaml',
);
const dataSources = set('json ndjson csv tsv yaml yml toml xml xlsx ods');
const dataTargets = set('json ndjson csv tsv yaml toml xml html md xlsx ods sql pdf');
const subSources = set('srt vtt ass ssa sbv');
const subTargets = set('srt vtt ass sbv txt');
const meshFormats = set('obj stl ply glb gltf');
const fontSources = set('ttf otf woff eot');
const fontTargets = set('ttf otf woff eot');
const gisFormats = set('geojson kml gpx kmz');
const archiveSources = set('zip tar tgz gz 7z rar bz2 xz');
const archiveTargets = set('zip tar tgz 7z');

function engineFor(from: string, to: string): string | undefined {
  const f = from.toLowerCase();
  const t = to.toLowerCase();
  if (f === t) return undefined;
  // CAD drawings can also be exported as SVG
  if ((f === 'dwg' || f === 'dxf') && t === 'svg') return 'cad';
  // images
  if (imageInputs.has(f) && imageOutputs.has(t)) return 'image';
  if (f === 'gif' && videoOutputs.has(t)) return 'media';
  // video / audio
  if (videoInputs.has(f)) {
    if (audioEngineTargets.has(t)) return 'audio';
    if (t === 'm4a' || videoOutputs.has(t) || t === 'gif' || stillTargets.has(t)) return 'media';
  }
  if (audioInputs.has(f)) {
    if (audioEngineTargets.has(t)) return 'audio';
    if (t === 'm4a' || videoOutputs.has(t)) return 'media';
  }
  if (pcmInputs.has(f) && audioEngineTargets.has(t)) return 'audio';
  // PDF
  if (f === 'pdf') {
    if (stillTargets.has(t) || t === 'gif') return 'pdfimg';
    if (docOutputs.has(t)) return 'doc2';
    return undefined;
  }
  // documents
  if (docInputs.has(f)) {
    if (t === 'pdf') return 'pdf';
    if (pageImages.has(t)) return 'docimg';
    if (oldDocPairs.has(`${f}>${t}`)) return 'document';
    if (docOutputs.has(t)) return 'doc2';
  }
  // data & spreadsheets
  if (oldDataPairs.has(`${f}>${t}`)) return 'data';
  if (dataSources.has(f) && dataTargets.has(t) && !(f === 'yml' && t === 'yaml')) return 'data';
  if ((f === 'yml' && t === 'yaml') || (f === 'yaml' && t === 'yml')) return undefined;
  // subtitles
  if (subSources.has(f) && subTargets.has(t)) return 'subtitle';
  // 3D
  if ((f === 'glb' && t === 'gltf') || (f === 'gltf' && t === 'glb')) return 'model';
  if (meshFormats.has(f) && meshFormats.has(t)) return 'mesh';
  // fonts
  if (fontSources.has(f) && fontTargets.has(t) && !((f === 'ttf' && t === 'otf') || (f === 'otf' && t === 'ttf'))) return 'font';
  // GIS (+ CSV with lat/lon columns)
  if ((gisFormats.has(f) && gisFormats.has(t)) || (f === 'csv' && gisFormats.has(t)) || (gisFormats.has(f) && t === 'csv')) return 'gis';
  // archives
  if (archiveSources.has(f) && archiveTargets.has(t)) return 'archive';
  return undefined;
}

for (const a of FORMATS) {
  for (const b of FORMATS) {
    const engine = engineFor(a.ext, b.ext);
    if (engine) CONVERSIONS.push({ from: a.ext, to: b.ext, engine });
  }
}

export function isSupported(from: string, to: string): boolean {
  return engineFor(from, to) !== undefined;
}

export function supportedTargetsFor(from: string): string[] {
  const f = FORMATS.find((x) => x.ext === from.toLowerCase());
  if (!f) return [];
  return FORMATS.filter((t) => t.ext !== f.ext && isSupported(f.ext, t.ext)).map((t) => t.ext);
}

export function supportedPairsForCategory(cat: FormatCategory): { from: string; to: string }[] {
  return CONVERSIONS.filter((c) => {
    const from = FORMATS.find((f) => f.ext === c.from);
    const to = FORMATS.find((f) => f.ext === c.to);
    return from?.category === cat || to?.category === cat;
  }).map((c) => ({ from: c.from, to: c.to }));
}

export function allSupportedPairs(): { from: string; to: string }[] {
  return CONVERSIONS.map((c) => ({ from: c.from, to: c.to }));
}

export function getConversionSpec(from: string, to: string): ConversionSpec | undefined {
  const engine = engineFor(from, to);
  return engine ? { from: from.toLowerCase(), to: to.toLowerCase(), engine } : undefined;
}

// Keep the per-format input/output badges in sync with the real conversion rules.
for (const c of CONVERSIONS) {
  const a = FORMATS.find((f) => f.ext === c.from);
  const b = FORMATS.find((f) => f.ext === c.to);
  if (a) a.canInput = true;
  if (b) b.canOutput = true;
}
