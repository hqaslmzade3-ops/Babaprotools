// Which "many files -> one file" merges are possible for a set of input files (pure, no heavy imports).
const set = (s: string) => new Set(s.split(' '));
const IMAGES = set('png jpg jpeg jfif webp gif bmp avif svg ico tiff tif tga ppm pgm pbm pnm heic heif psd dwg dxf');
const DOCS = set('docx odt rtf epub fb2 pptx odp md html htm txt');
const AUDIO = set('mp3 wav ogg flac aac m4a opus aiff aif au');
const DATA = set('csv tsv json ndjson xlsx ods yaml yml toml xml');

export const BUNDLE_TARGETS = ['zip', '7z', 'tar', 'tgz'];

export function mergeTargetsFor(exts: string[]): string[] {
  if (exts.length < 2) return [];
  const all = (s: Set<string>) => exts.every((e) => s.has(e));
  const out: string[] = [];
  if (all(IMAGES)) out.push('pdf', 'gif');
  else if (exts.every((e) => IMAGES.has(e) || DOCS.has(e) || e === 'pdf')) {
    out.push('pdf');
    if (exts.every((e) => DOCS.has(e))) out.push('docx', 'odt', 'rtf', 'epub', 'txt', 'html', 'md');
  } else if (all(AUDIO)) out.push('wav', 'mp3', 'flac', 'aiff', 'au');
  else if (all(DATA)) out.push('csv', 'xlsx', 'ods', 'json', 'tsv', 'md', 'html');
  if (all(DOCS) && !out.includes('docx')) out.push('docx', 'odt', 'rtf', 'epub', 'txt', 'html', 'md');
  return [...out, ...BUNDLE_TARGETS];
}

export const isImageExt = (e: string) => IMAGES.has(e);
export const isDocExt = (e: string) => DOCS.has(e);
export const isAudioExt = (e: string) => AUDIO.has(e);
export const isDataExt = (e: string) => DATA.has(e);
