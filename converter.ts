export interface BlobMeta {
  blob: Blob;
  name: string;
}

export type Engine = (file: File, to: string, onProgress?: (pct: number) => void) => Promise<BlobMeta>;

export function stripExt(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(0, i) : name;
}

export function getExt(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function safeName(name: string, to: string): string {
  return `${stripExt(name).replace(/[\\/:*?"<>|]/g, '_')}.${to}`;
}

/** Hard limit that protects the browser tab from out-of-memory crashes. */
export const MAX_FILE_BYTES = 1024 * 1024 * 1024;

export async function runConversion(
  file: File,
  to: string,
  onProgress?: (pct: number) => void,
): Promise<BlobMeta> {
  const { getConversionSpec } = await import('../data/conversions');
  const spec = getConversionSpec(getExt(file.name), to);
  if (!spec) throw new Error('unsupported_conversion');
  if (file.size > MAX_FILE_BYTES) throw new Error('file_too_large');
  onProgress?.(2);
  const load = async () => {
    switch (spec.engine) {
      case 'image': return (await import('./image_engine')).convertImage(file, to, onProgress);
      case 'audio': return (await import('./audio_engine')).convertAudio(file, to, onProgress);
      case 'media': return (await import('./media_engine')).convertMedia(file, to, onProgress);
      case 'document': return (await import('./text_engine')).convertDocument(file, to, onProgress);
      case 'subtitle': return (await import('./text_engine')).convertSubtitle(file, to, onProgress);
      default: return (await import('./extra_converter')).convertExtra(spec.engine, file, to, onProgress);
    }
  };
  return load();
}
