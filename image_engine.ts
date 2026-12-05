import { buildIco, buildIcns, buildPdf, encodeBmp, encodePpm, encodeTga, encodeTiff } from './encoders';
import { encodeGifImage } from './gif_anim';
import { loadImage } from './image_io';
import type { LoadedImage } from './image_io';
import { safeName } from './converter';
import type { BlobMeta } from './converter';

type Progress = ((p: number) => void) | undefined;

const OPAQUE_TARGETS = new Set(['jpg', 'jpeg', 'bmp', 'gif', 'ppm', 'pdf']);

export function toBlob(canvas: HTMLCanvasElement, mime: string, quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('image_encode_failed'))), mime, quality));
}

export async function toBytes(canvas: HTMLCanvasElement, mime: string, quality = 0.92): Promise<Uint8Array> {
  return new Uint8Array(await (await toBlob(canvas, mime, quality)).arrayBuffer());
}

export function drawToCanvas(img: LoadedImage, opaque: boolean, size?: { w: number; h: number }): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size?.w ?? img.width;
  canvas.height = size?.h ?? img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas_unavailable');
  if (opaque) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Square canvas with the image centered ("contain") on a transparent background. */
function squareCanvas(img: LoadedImage, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const x = c.getContext('2d');
  if (!x) throw new Error('canvas_unavailable');
  x.imageSmoothingQuality = 'high';
  const k = Math.min(size / img.width, size / img.height);
  const w = img.width * k;
  const h = img.height * k;
  x.drawImage(img.source, (size - w) / 2, (size - h) / 2, w, h);
  return c;
}

/** Encode an already drawn canvas into any raster target (PNG/JPG/WEBP/BMP/GIF/TIFF/TGA/PPM/PDF). */
export async function encodeCanvas(canvas: HTMLCanvasElement, to: string): Promise<Blob> {
  const { width: w, height: h } = canvas;
  if (to === 'png' || to === 'jpg' || to === 'jpeg' || to === 'webp') {
    const mime = to === 'png' ? 'image/png' : to === 'webp' ? 'image/webp' : 'image/jpeg';
    let blob = await toBlob(canvas, mime);
    // Some browsers silently fall back to PNG for unsupported encoders — that would be a fake conversion.
    if (blob.type !== mime) {
      if (to === 'webp') throw new Error('image_encode_failed');
      blob = new Blob([blob], { type: mime });
    }
    return blob;
  }
  if (to === 'pdf') {
    const jpeg = await toBytes(canvas, 'image/jpeg');
    return new Blob([buildPdf([{ jpeg, w, h, wPt: w * 0.75, hPt: h * 0.75 }]) as BlobPart], { type: 'application/pdf' });
  }
  const px = canvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  const mk = (b: Uint8Array, t: string) => new Blob([b as BlobPart], { type: t });
  switch (to) {
    case 'bmp': return mk(encodeBmp(px, w, h), 'image/bmp');
    case 'gif': return mk(encodeGifImage(px, w, h), 'image/gif');
    case 'tiff':
    case 'tif': return mk(encodeTiff(px, w, h), 'image/tiff');
    case 'tga': return mk(encodeTga(px, w, h), 'image/x-tga');
    case 'ppm': return mk(encodePpm(px, w, h), 'image/x-portable-pixmap');
    default: throw new Error('unsupported_target');
  }
}

export async function convertImage(file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  onProgress?.(10);
  const img = await loadImage(file);
  try {
    onProgress?.(35);
    const name = safeName(file.name, to);
    const make = (bytes: Uint8Array, type: string): BlobMeta => ({ blob: new Blob([bytes as BlobPart], { type }), name });

    if (to === 'ico') {
      const max = Math.max(img.width, img.height);
      const sizes = [16, 32, 48, 64, 128, 256].filter((s) => s <= max);
      if (!sizes.length) sizes.push(16);
      const images = [];
      for (const size of sizes) images.push({ size, png: await toBytes(squareCanvas(img, size), 'image/png') });
      return make(buildIco(images), 'image/x-icon');
    }
    if (to === 'icns') {
      const types: [number, string][] = [[16, 'icp4'], [32, 'icp5'], [64, 'icp6'], [128, 'ic07'], [256, 'ic08'], [512, 'ic09'], [1024, 'ic10']];
      const max = Math.max(img.width, img.height);
      const images = [];
      for (const [size, type] of types) {
        if (size > 256 && size > max) continue;
        images.push({ type, png: await toBytes(squareCanvas(img, size), 'image/png') });
      }
      return make(buildIcns(images), 'image/icns');
    }

    const canvas = drawToCanvas(img, OPAQUE_TARGETS.has(to));
    onProgress?.(60);
    const blob = await encodeCanvas(canvas, to);
    onProgress?.(95);
    return { blob, name };
  } finally {
    img.close();
  }
}
