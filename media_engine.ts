// Real-time media conversion engine (MediaRecorder based, no external libs).
// Video -> MP4/WebM, audio/video -> M4A/OGG, audio -> MP4/WebM (neon visualizer), GIF -> MP4/WebM.
import { getExt, stripExt } from './converter';
import { buildLut, buildPalette, encodeGifFrames, indexFrame } from './gif_anim';
import type { GifFrame } from './gif_anim';
import type { BlobMeta } from './converter';

let cancelled = false;
let activeCancel: (() => void) | null = null;

/** Stops a running real-time conversion (used by the Cancel button). */
export function cancelMedia(): void {
  cancelled = true;
  activeCancel?.();
}

const VIDEO_TYPES = new Set(['mp4', 'mov', 'webm', 'm4v', 'mkv', 'ogv', '3gp']);

const MIMES: Record<string, string[]> = {
  mp4: [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4;codecs=avc1',
    'video/mp4',
  ],
  webm: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm'],
  m4a: ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'],
  ogg: ['audio/ogg;codecs=opus', 'audio/ogg;codecs=vorbis', 'audio/ogg'],
};

function pickMime(to: string): string {
  if (typeof MediaRecorder === 'undefined') throw new Error('recorder_unsupported');
  const m = (MIMES[to] ?? []).find((x) => MediaRecorder.isTypeSupported(x));
  if (!m) throw new Error('recorder_unsupported');
  return m;
}

function outName(file: File, to: string): string {
  return `${stripExt(file.name).replace(/[\\/:*?"<>|]/g, '_')}.${to}`;
}

function loadMedia(file: File, kind: 'video' | 'audio'): Promise<HTMLMediaElement> {
  return new Promise((resolve, reject) => {
    const el = document.createElement(kind);
    el.preload = 'auto';
    (el as HTMLVideoElement).playsInline = true;
    el.src = URL.createObjectURL(file);
    el.onloadedmetadata = () => resolve(el);
    el.onerror = () => reject(new Error('decode_failed'));
  });
}

async function audioGraph(el: HTMLMediaElement) {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ac = new Ctx();
  await ac.resume();
  const src = ac.createMediaElementSource(el);
  const dest = ac.createMediaStreamDestination();
  src.connect(dest);
  return { ac, src, dest };
}

async function withRecorder(stream: MediaStream, mime: string, run: () => Promise<void>): Promise<Blob> {
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 192_000 });
  const chunks: BlobPart[] = [];
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  const stopped = new Promise<void>((r) => (rec.onstop = () => r()));
  rec.start(500);
  try {
    await run();
  } finally {
    if (rec.state !== 'inactive') rec.stop();
  }
  await stopped;
  stream.getTracks().forEach((t) => t.stop());
  return new Blob(chunks, { type: mime.split(';')[0] });
}

function playToEnd(el: HTMLMediaElement, tick: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const iv = window.setInterval(tick, 33);
    const done = () => {
      window.clearInterval(iv);
      activeCancel = null;
    };
    activeCancel = () => {
      done();
      el.pause();
      reject(new Error('cancelled'));
    };
    el.onended = () => {
      done();
      tick();
      resolve();
    };
    el.onerror = () => {
      done();
      reject(new Error('decode_failed'));
    };
    el.play().catch(() => {
      done();
      reject(new Error('decode_failed'));
    });
  });
}

const progressOf = (el: HTMLMediaElement) =>
  Number.isFinite(el.duration) && el.duration > 0 ? Math.min(98, 8 + (el.currentTime / el.duration) * 90) : 50;

// ---------------------------------------------------------------- audio only (M4A / OGG)
async function toAudioOnly(file: File, to: string, onProgress?: (p: number) => void): Promise<BlobMeta> {
  const mime = pickMime(to);
  const el = await loadMedia(file, VIDEO_TYPES.has(getExt(file.name)) ? 'video' : 'audio');
  const { ac, dest } = await audioGraph(el);
  onProgress?.(8);
  const blob = await withRecorder(dest.stream, mime, () => playToEnd(el, () => onProgress?.(progressOf(el))));
  void ac.close();
  URL.revokeObjectURL(el.src);
  return { blob, name: outName(file, to) };
}

// ---------------------------------------------------------------- video -> video
async function videoToVideo(file: File, to: string, onProgress?: (p: number) => void): Promise<BlobMeta> {
  const mime = pickMime(to);
  const v = (await loadMedia(file, 'video')) as HTMLVideoElement;
  if (!v.videoWidth) throw new Error('decode_failed');
  const scale = Math.min(1, 1920 / v.videoWidth);
  const w = Math.max(2, Math.round((v.videoWidth * scale) / 2) * 2);
  const h = Math.max(2, Math.round((v.videoHeight * scale) / 2) * 2);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('canvas_unavailable');
  const { ac, dest } = await audioGraph(v);
  const stream = new MediaStream([...dest.stream.getAudioTracks(), ...canvas.captureStream(30).getVideoTracks()]);
  onProgress?.(8);
  const blob = await withRecorder(stream, mime, () =>
    playToEnd(v, () => {
      ctx.drawImage(v, 0, 0, w, h);
      onProgress?.(progressOf(v));
    }),
  );
  void ac.close();
  URL.revokeObjectURL(v.src);
  return { blob, name: outName(file, to) };
}

// ---------------------------------------------------------------- audio -> video (neon visualizer)
function drawNeon(
  ctx: CanvasRenderingContext2D,
  data: Uint8Array,
  w: number,
  h: number,
  title: string,
  progress: number,
  t: number,
) {
  ctx.fillStyle = '#02030a';
  ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(w / 2, h * 0.55, 20, w / 2, h * 0.55, w * 0.6);
  glow.addColorStop(0, 'rgba(0,240,255,0.16)');
  glow.addColorStop(0.6, 'rgba(139,92,246,0.07)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(0,240,255,0.07)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  const bars = 56;
  const bw = (w * 0.8) / bars;
  const x0 = w * 0.1;
  const base = h * 0.62;
  const grad = ctx.createLinearGradient(0, base - 260, 0, base + 260);
  grad.addColorStop(0, '#00f0ff');
  grad.addColorStop(0.5, '#8b5cf6');
  grad.addColorStop(1, '#ff2bd6');
  ctx.fillStyle = grad;
  ctx.shadowColor = '#00f0ff';
  ctx.shadowBlur = 18;
  for (let i = 0; i < bars; i++) {
    const v = data[Math.floor((i / bars) * data.length * 0.7)] / 255;
    const bh = 6 + v * 250;
    const x = x0 + i * bw;
    ctx.fillRect(x, base - bh, bw * 0.62, bh);
    ctx.globalAlpha = 0.28;
    ctx.fillRect(x, base + 6, bw * 0.62, bh * 0.55);
    ctx.globalAlpha = 1;
  }
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#f5f8ff';
  ctx.font = '700 42px "Oxanium Variable", "Oxanium", "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.shadowColor = '#00f0ff';
  ctx.shadowBlur = 16;
  ctx.fillText(title.length > 38 ? title.slice(0, 37) + '…' : title, w / 2, h * 0.17);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(0,240,255,0.18)';
  ctx.fillRect(w * 0.1, h * 0.9, w * 0.8, 4);
  ctx.fillStyle = '#00f0ff';
  ctx.fillRect(w * 0.1, h * 0.9, w * 0.8 * progress, 4);
  ctx.fillStyle = 'rgba(145,164,192,0.8)';
  ctx.font = '500 20px "Space Grotesk Variable", "Space Grotesk", Arial, sans-serif';
  ctx.fillText('BaBaPro Tools', w / 2, h * 0.96 + Math.sin(t / 600) * 0);
}

async function audioToVideo(file: File, to: string, onProgress?: (p: number) => void): Promise<BlobMeta> {
  const mime = pickMime(to);
  const a = await loadMedia(file, 'audio');
  const w = 1280;
  const h = 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('canvas_unavailable');
  const { ac, src, dest } = await audioGraph(a);
  const analyser = ac.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.78;
  src.connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);
  const stream = new MediaStream([...dest.stream.getAudioTracks(), ...canvas.captureStream(30).getVideoTracks()]);
  const title = stripExt(file.name);
  const t0 = performance.now();
  onProgress?.(8);
  const blob = await withRecorder(stream, mime, () =>
    playToEnd(a, () => {
      analyser.getByteFrequencyData(data);
      const prog = Number.isFinite(a.duration) && a.duration > 0 ? a.currentTime / a.duration : 0;
      drawNeon(ctx, data, w, h, title, prog, performance.now() - t0);
      onProgress?.(progressOf(a));
    }),
  );
  void ac.close();
  URL.revokeObjectURL(a.src);
  return { blob, name: outName(file, to) };
}

// ---------------------------------------------------------------- GIF -> video
interface DecodedFrame {
  image: CanvasImageSource & { close: () => void; duration?: number | null; displayWidth: number; displayHeight: number };
}
interface ImageDecoderLike {
  tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } };
  decode: (o: { frameIndex: number }) => Promise<DecodedFrame>;
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

async function gifToVideo(file: File, to: string, onProgress?: (p: number) => void): Promise<BlobMeta> {
  const mime = pickMime(to);
  const Dec = (window as unknown as { ImageDecoder?: new (o: { data: ArrayBuffer; type: string }) => ImageDecoderLike }).ImageDecoder;
  if (!Dec) throw new Error('recorder_unsupported');
  const dec = new Dec({ data: await file.arrayBuffer(), type: 'image/gif' });
  await dec.tracks.ready;
  const n = dec.tracks.selectedTrack.frameCount;
  const first = await dec.decode({ frameIndex: 0 });
  const w = Math.max(2, Math.round(first.image.displayWidth / 2) * 2);
  const h = Math.max(2, Math.round(first.image.displayHeight / 2) * 2);
  first.image.close();
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('canvas_unavailable');
  const vstream = canvas.captureStream(30);
  const track = vstream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
  const delays: number[] = [];
  const frames: ImageBitmap[] = [];
  for (let i = 0; i < n; i++) {
    const { image } = await dec.decode({ frameIndex: i });
    delays.push(Math.max(20, (image.duration ?? 100000) / 1000));
    frames.push(await createImageBitmap(image as unknown as ImageBitmapSource));
    image.close();
    onProgress?.(5 + (i / n) * 25);
  }
  const total = delays.reduce((a, b) => a + b, 0);
  const loops = Math.max(1, Math.ceil(2000 / total));
  const blob = await withRecorder(vstream, mime, async () => {
    for (let l = 0; l < loops; l++) {
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(frames[i], 0, 0, w, h);
        let left = delays[i];
        while (left > 0) {
          if (cancelled) throw new Error('cancelled');
          track.requestFrame?.();
          const step = Math.min(33, left);
          await sleep(step);
          left -= step;
        }
        onProgress?.(30 + (((l * n + i) / (loops * n)) * 65));
      }
    }
  });
  frames.forEach((f) => f.close());
  return { blob, name: outName(file, to) };
}

// ---------------------------------------------------------------- video -> animated GIF
function seekTo(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(v.currentTime - t) < 1e-3 && v.readyState >= 2) return resolve();
    const done = () => {
      v.removeEventListener('seeked', done);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(done, 4000);
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });
}

async function videoToGif(file: File, onProgress?: (p: number) => void): Promise<BlobMeta> {
  const v = (await loadMedia(file, 'video')) as HTMLVideoElement;
  if (!v.videoWidth) throw new Error('decode_failed');
  const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 5;
  const fps = Math.max(2, Math.min(12, Math.floor(240 / dur)));
  const total = Math.max(1, Math.floor(dur * fps));
  const scale = Math.min(1, (total > 150 ? 360 : 480) / v.videoWidth);
  const w = Math.max(2, Math.round(v.videoWidth * scale));
  const h = Math.max(2, Math.round(v.videoHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas_unavailable');
  const grab = async (i: number) => {
    if (cancelled) throw new Error('cancelled');
    await seekTo(v, Math.min(i / fps, Math.max(0, dur - 0.05)));
    ctx.drawImage(v, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  };
  // pass 1: palette from up to 24 evenly spaced frames
  const picks = Math.min(total, 24);
  const stride = Math.max(1, Math.floor((w * h * picks) / 150000));
  const samples: number[] = [];
  for (let k = 0; k < picks; k++) {
    const px = await grab(Math.floor((k * total) / picks));
    for (let i = 0; i < w * h; i += stride) samples.push(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
    onProgress?.(5 + (k / picks) * 15);
  }
  const pal = buildPalette(Uint8Array.from(samples));
  const lut = buildLut(pal);
  // pass 2: every frame
  const frames: GifFrame[] = [];
  for (let i = 0; i < total; i++) {
    frames.push({ idx: indexFrame(await grab(i), w, h, pal, lut), delay: Math.max(2, Math.round(100 / fps)) });
    onProgress?.(20 + (i / total) * 72);
  }
  const bytes = encodeGifFrames(frames, w, h, pal, 0);
  URL.revokeObjectURL(v.src);
  return { blob: new Blob([bytes as BlobPart], { type: 'image/gif' }), name: outName(file, 'gif') };
}

// ---------------------------------------------------------------- video -> still image
async function videoToImage(file: File, to: string, onProgress?: (p: number) => void): Promise<BlobMeta> {
  const { encodeCanvas, drawToCanvas } = await import('./image_engine');
  const v = (await loadMedia(file, 'video')) as HTMLVideoElement;
  if (!v.videoWidth) throw new Error('decode_failed');
  const dur = Number.isFinite(v.duration) ? v.duration : 0;
  await seekTo(v, Math.min(1, dur * 0.1));
  onProgress?.(50);
  const canvas = drawToCanvas({ source: v, width: v.videoWidth, height: v.videoHeight, close: () => undefined }, to !== 'png' && to !== 'webp' && to !== 'tiff' && to !== 'tif' && to !== 'tga');
  const blob = await encodeCanvas(canvas, to);
  URL.revokeObjectURL(v.src);
  return { blob, name: outName(file, to) };
}

// ---------------------------------------------------------------- dispatch
export async function convertMedia(file: File, to: string, onProgress?: (p: number) => void): Promise<BlobMeta> {
  cancelled = false;
  const from = getExt(file.name);
  if (to === 'gif') return videoToGif(file, onProgress);
  if (['png', 'jpg', 'jpeg', 'webp', 'bmp', 'tiff', 'tif', 'tga', 'ppm'].includes(to)) return videoToImage(file, to, onProgress);
  if (to === 'm4a' || to === 'ogg') return toAudioOnly(file, to, onProgress);
  if (to === 'mp4' || to === 'webm') {
    if (from === 'gif') return gifToVideo(file, to, onProgress);
    if (VIDEO_TYPES.has(from)) return videoToVideo(file, to, onProgress);
    return audioToVideo(file, to, onProgress);
  }
  throw new Error('unsupported_target');
}
