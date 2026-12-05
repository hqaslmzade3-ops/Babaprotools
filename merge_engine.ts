// Many files -> ONE output: PDF (images / documents / PDFs), animated GIF, joined audio, merged documents / tables, or one archive.
import { PDFDocument } from 'pdf-lib';
import { BUNDLE_TARGETS, isAudioExt, isDataExt, isDocExt, isImageExt } from './merge_rules';
import { getExt } from './converter';
import type { BlobMeta } from './converter';
import { createZip, uniqueNames } from './zip';
import { gzip, writeTar } from './archive';
import type { Entry } from './archive';

type Progress = ((p: number) => void) | undefined;

async function bundle(files: File[], to: string, onProgress: Progress): Promise<BlobMeta> {
  const names = uniqueNames(files.map((f) => f.name));
  const entries: Entry[] = [];
  for (let i = 0; i < files.length; i++) {
    entries.push({ name: names[i], data: new Uint8Array(await files[i].arrayBuffer()) });
    onProgress?.(10 + (i / files.length) * 70);
  }
  const name = `babapro-archive.${to}`;
  if (to === 'zip') return { blob: await createZip(entries.map((e) => ({ name: e.name, blob: new Blob([e.data as BlobPart]) }))), name };
  if (to === '7z') {
    const { create7z } = await import('./sevenzip_engine');
    return { blob: new Blob([(await create7z(entries)) as BlobPart], { type: 'application/x-7z-compressed' }), name };
  }
  const tar = writeTar(entries);
  if (to === 'tar') return { blob: new Blob([tar as BlobPart], { type: 'application/x-tar' }), name };
  return { blob: new Blob([(await gzip(tar)) as BlobPart], { type: 'application/gzip' }), name };
}

async function mergePdf(files: File[], onProgress: Progress): Promise<BlobMeta> {
  const out = await PDFDocument.create();
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const ext = getExt(f.name);
    let bytes: Uint8Array;
    if (ext === 'pdf') bytes = new Uint8Array(await f.arrayBuffer());
    else if (isImageExt(ext)) bytes = new Uint8Array(await (await (await import('./image_engine')).convertImage(f, 'pdf')).blob.arrayBuffer());
    else bytes = new Uint8Array(await (await (await import('./extra_converter')).convertExtra('pdf', f, 'pdf')).blob.arrayBuffer());
    let src: PDFDocument;
    try {
      src = await PDFDocument.load(bytes);
    } catch {
      throw new Error('pdf_password');
    }
    for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
    onProgress?.(10 + ((i + 1) / files.length) * 85);
  }
  return { blob: new Blob([(await out.save()) as BlobPart], { type: 'application/pdf' }), name: 'babapro-merged.pdf' };
}

async function imagesToGif(files: File[], onProgress: Progress): Promise<BlobMeta> {
  const { loadImage } = await import('./image_io');
  const { buildLut, buildPalette, encodeGifFrames, indexFrame } = await import('./gif_anim');
  const first = await loadImage(files[0]);
  const scale = Math.min(1, 480 / first.width);
  const w = Math.max(2, Math.round(first.width * scale));
  const h = Math.max(2, Math.round(first.height * scale));
  first.close();
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas_unavailable');
  const pixels: Uint8ClampedArray[] = [];
  for (let i = 0; i < files.length; i++) {
    const img = await loadImage(files[i]);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    const k = Math.min(w / img.width, h / img.height);
    ctx.drawImage(img.source, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k);
    pixels.push(ctx.getImageData(0, 0, w, h).data);
    img.close();
    onProgress?.(10 + ((i + 1) / files.length) * 50);
  }
  const stride = Math.max(1, Math.floor((w * h * pixels.length) / 150000));
  const samples: number[] = [];
  for (const px of pixels) for (let i = 0; i < w * h; i += stride) samples.push(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
  const pal = buildPalette(Uint8Array.from(samples));
  const lut = buildLut(pal);
  const frames = pixels.map((px) => ({ idx: indexFrame(px, w, h, pal, lut), delay: 100 }));
  onProgress?.(90);
  return { blob: new Blob([encodeGifFrames(frames, w, h, pal, 0) as BlobPart], { type: 'image/gif' }), name: 'babapro-animation.gif' };
}

async function joinAudio(files: File[], to: string, onProgress: Progress): Promise<BlobMeta> {
  const { decodeAudio, encodeBuffer, resample } = await import('./audio_engine');
  const bufs: AudioBuffer[] = [];
  for (let i = 0; i < files.length; i++) {
    bufs.push(await decodeAudio(files[i]));
    onProgress?.(10 + ((i + 1) / files.length) * 50);
  }
  const rate = bufs[0].sampleRate;
  const parts: AudioBuffer[] = [];
  for (const b of bufs) parts.push(b.sampleRate === rate ? b : await resample(b, rate));
  const channels = Math.min(2, Math.max(...parts.map((b) => b.numberOfChannels)));
  const total = parts.reduce((n, b) => n + b.length, 0);
  const out = new AudioBuffer({ length: total, numberOfChannels: channels, sampleRate: rate });
  for (let c = 0; c < channels; c++) {
    const data = new Float32Array(total);
    let off = 0;
    for (const b of parts) {
      data.set(b.getChannelData(Math.min(c, b.numberOfChannels - 1)), off);
      off += b.length;
    }
    out.copyToChannel(data, c);
  }
  onProgress?.(75);
  return { blob: await encodeBuffer(out, to), name: `babapro-joined.${to}` };
}

export async function runMerge(files: File[], to: string, onProgress?: Progress): Promise<BlobMeta> {
  if (files.length < 2) throw new Error('unsupported_conversion');
  const exts = files.map((f) => getExt(f.name));
  onProgress?.(5);
  if (BUNDLE_TARGETS.includes(to)) return bundle(files, to, onProgress);
  if (to === 'pdf') return mergePdf(files, onProgress);
  if (to === 'gif' && exts.every(isImageExt)) return imagesToGif(files, onProgress);
  if (exts.every(isAudioExt)) return joinAudio(files, to, onProgress);
  const x = await import('./extra_converter');
  if (exts.every(isDocExt)) {
    const docs = [];
    for (let i = 0; i < files.length; i++) {
      docs.push(await x.loadDoc(files[i]));
      onProgress?.(10 + ((i + 1) / files.length) * 50);
    }
    const merged: import('./extra_converter').Doc = {
      blocks: docs.flatMap((d, i) => d.blocks.map((b, k) => (i > 0 && k === 0 ? { ...b, gap: 48 } : b))),
      html: docs.every((d) => d.html) ? docs.map((d) => d.html).join('\n<hr>\n') : null,
      title: docs[0].title,
    };
    const res = await x.docOutput(merged, to, `babapro-merged.${to}`, onProgress);
    return res;
  }
  if (exts.every(isDataExt)) {
    const parts = [];
    for (const f of files) parts.push(await x.loadData(f));
    return x.dataOutput(x.mergeLoaded(parts), to, `babapro-merged.${to}`, onProgress);
  }
  throw new Error('unsupported_conversion');
}
