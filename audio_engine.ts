// Audio decoding (native sample rate preserved) and lossless / MP3 encoders.
import { encodeAiff, encodeAu } from './encoders';
import { encodeFlac } from './flac';
import { getExt, safeName } from './converter';
import type { BlobMeta } from './converter';

type Progress = ((p: number) => void) | undefined;

// ---------------------------------------------------------------- sample-rate probing
const MP3_RATES = [[11025, 12000, 8000], [0, 0, 0], [22050, 24000, 16000], [44100, 48000, 32000]];

export function probeSampleRate(b: Uint8Array): number | undefined {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (o: number, s: string) => s.split('').every((c, i) => b[o + i] === c.charCodeAt(0));
  if (tag(0, 'RIFF') && tag(8, 'WAVE')) {
    for (let o = 12; o + 8 < b.length; ) {
      const len = v.getUint32(o + 4, true);
      if (tag(o, 'fmt ')) return v.getUint32(o + 12, true);
      o += 8 + len + (len & 1);
    }
  }
  if (tag(0, 'fLaC') && b.length > 21) return (b[18] << 12) | (b[19] << 4) | (b[20] >> 4);
  if (tag(0, 'OggS')) {
    const i = b.subarray(0, 512).findIndex((_, k) => b[k] === 1 && tag(k + 1, 'vorbis'));
    if (i >= 0) return v.getUint32(i + 12, true);
    return 48000;
  }
  if (tag(4, 'ftyp')) {
    const lim = Math.min(b.length - 40, 64 * 1024 * 1024);
    for (let k = 0; k < lim; k++) {
      if (b[k] === 0x6d && b[k + 1] === 0x70 && b[k + 2] === 0x34 && b[k + 3] === 0x61) return v.getUint16(k + 28, false) || undefined;
    }
    return undefined;
  }
  let o = 0;
  if (tag(0, 'ID3') && b.length > 10) o = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]);
  for (let k = o; k < Math.min(b.length - 4, o + 65536); k++) {
    if (b[k] === 0xff && (b[k + 1] & 0xe0) === 0xe0) {
      const ver = (b[k + 1] >> 3) & 3;
      const idx = (b[k + 2] >> 2) & 3;
      if (ver !== 1 && idx !== 3 && ((b[k + 1] >> 1) & 3) !== 0) return MP3_RATES[ver][idx];
    }
  }
  return undefined;
}

// ---------------------------------------------------------------- AIFF / AU decoding
function makeBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
  const buf = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate });
  channels.forEach((c, i) => buf.copyToChannel(c, i));
  return buf;
}

function decodeAiff(ab: ArrayBuffer): AudioBuffer {
  const v = new DataView(ab);
  const str = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (str(0) !== 'FORM') throw new Error('audio_decode_failed');
  let ch = 0, frames = 0, bits = 0, rate = 0, little = false, data = -1;
  for (let o = 12; o + 8 <= ab.byteLength; ) {
    const id = str(o);
    const len = v.getUint32(o + 4, false);
    if (id === 'COMM') {
      ch = v.getUint16(o + 8, false);
      frames = v.getUint32(o + 10, false);
      bits = v.getUint16(o + 14, false);
      const exp = v.getUint16(o + 16, false) & 0x7fff;
      const mant = Number(v.getBigUint64(o + 18, false));
      rate = Math.round(mant * 2 ** (exp - 16383 - 63));
      if (len > 18 && str(o + 26) === 'sowt') little = true;
      else if (len > 18 && str(o + 26) !== 'NONE') throw new Error('audio_decode_failed');
    } else if (id === 'SSND') data = o + 16 + v.getUint32(o + 8, false);
    o += 8 + len + (len & 1);
  }
  if (!ch || data < 0 || ![8, 16, 24, 32].includes(bits)) throw new Error('audio_decode_failed');
  const bytes = bits / 8;
  const out = Array.from({ length: ch }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < ch; c++) {
      const o = data + (i * ch + c) * bytes;
      let s: number;
      if (bits === 8) s = v.getInt8(o) / 128;
      else if (bits === 16) s = v.getInt16(o, little) / 32768;
      else if (bits === 24) {
        const x = little ? v.getUint8(o) | (v.getUint8(o + 1) << 8) | (v.getUint8(o + 2) << 16) : (v.getUint8(o) << 16) | (v.getUint8(o + 1) << 8) | v.getUint8(o + 2);
        s = ((x << 8) >> 8) / 8388608;
      } else s = v.getInt32(o, little) / 2147483648;
      out[c][i] = s;
    }
  }
  return makeBuffer(out, rate);
}

function decodeAu(ab: ArrayBuffer): AudioBuffer {
  const v = new DataView(ab);
  if (v.getUint32(0, false) !== 0x2e736e64) throw new Error('audio_decode_failed');
  const off = v.getUint32(4, false);
  const enc = v.getUint32(12, false);
  const rate = v.getUint32(16, false);
  const ch = v.getUint32(20, false);
  const bytes = enc === 2 ? 1 : enc === 3 ? 2 : enc === 4 ? 3 : enc === 5 || enc === 6 ? 4 : enc === 7 ? 8 : 0;
  if (!bytes || !ch) throw new Error('audio_decode_failed');
  const frames = Math.floor((ab.byteLength - off) / (bytes * ch));
  const out = Array.from({ length: ch }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < ch; c++) {
      const o = off + (i * ch + c) * bytes;
      out[c][i] =
        enc === 2 ? v.getInt8(o) / 128 : enc === 3 ? v.getInt16(o, false) / 32768 : enc === 4 ? (((v.getUint8(o) << 16) | (v.getUint8(o + 1) << 8) | v.getUint8(o + 2)) << 8 >> 8) / 8388608 : enc === 5 ? v.getInt32(o, false) / 2147483648 : enc === 6 ? v.getFloat32(o, false) : v.getFloat64(o, false);
    }
  }
  return makeBuffer(out, rate);
}

export async function decodeAudio(file: File, onProgress?: Progress): Promise<AudioBuffer> {
  const ab = await file.arrayBuffer();
  onProgress?.(30);
  const ext = getExt(file.name);
  try {
    if (ext === 'aiff' || ext === 'aif' || ext === 'aifc') return decodeAiff(ab);
    if (ext === 'au' || ext === 'snd') return decodeAu(ab);
  } catch (e) {
    if (e instanceof Error && e.message === 'audio_decode_failed') throw e;
    throw new Error('audio_decode_failed');
  }
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const rate = probeSampleRate(new Uint8Array(ab));
  let ctx: AudioContext;
  try {
    ctx = rate && rate >= 8000 && rate <= 96000 ? new Ctx({ sampleRate: rate }) : new Ctx();
  } catch {
    ctx = new Ctx();
  }
  try {
    return await ctx.decodeAudioData(ab);
  } catch {
    throw new Error('audio_decode_failed');
  } finally {
    void ctx.close();
  }
}

// ---------------------------------------------------------------- encoders
function encodeWav(buffer: AudioBuffer): Blob {
  const numCh = buffer.numberOfChannels;
  const len = buffer.length * numCh * 2;
  const ab = new ArrayBuffer(44 + len);
  const view = new DataView(ab);
  const str = (o: number, s: string) => s.split('').forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  view.setUint32(4, 36 + len, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * numCh * 2, true);
  view.setUint16(32, numCh * 2, true);
  view.setUint16(34, 16, true);
  str(36, 'data');
  view.setUint32(40, len, true);
  const chans = Array.from({ length: numCh }, (_, c) => buffer.getChannelData(c));
  let off = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let c = 0; c < numCh; c++, off += 2) {
      const s = Math.max(-1, Math.min(1, chans[c][i]));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
  }
  return new Blob([ab], { type: 'audio/wav' });
}

export async function resample(buffer: AudioBuffer, rate: number): Promise<AudioBuffer> {
  const off = new OfflineAudioContext(Math.min(2, buffer.numberOfChannels), Math.ceil(buffer.duration * rate), rate);
  const src = off.createBufferSource();
  src.buffer = buffer;
  src.connect(off.destination);
  src.start();
  return off.startRendering();
}

const MP3_OK = new Set([8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000]);

async function encodeMp3(input: AudioBuffer): Promise<Blob> {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const buffer = MP3_OK.has(input.sampleRate) ? input : await resample(input, input.sampleRate > 48000 ? 48000 : 44100);
  const channels = Math.min(2, buffer.numberOfChannels);
  const enc = new Mp3Encoder(channels, buffer.sampleRate, channels === 1 ? 128 : 192);
  const to16 = (f: Float32Array) => Int16Array.from(f, (x) => Math.round(Math.max(-1, Math.min(1, x)) * (x < 0 ? 0x8000 : 0x7fff)));
  const left = to16(buffer.getChannelData(0));
  const right = channels > 1 ? to16(buffer.getChannelData(1)) : undefined;
  const chunks: BlobPart[] = [];
  const block = 1152 * 16;
  for (let i = 0; i < left.length; i += block) {
    const out = channels > 1 ? enc.encodeBuffer(left.subarray(i, i + block), right!.subarray(i, i + block)) : enc.encodeBuffer(left.subarray(i, i + block));
    if (out.length) chunks.push(new Uint8Array(out));
  }
  const end = enc.flush();
  if (end.length) chunks.push(new Uint8Array(end));
  return new Blob(chunks, { type: 'audio/mpeg' });
}

export async function convertAudio(file: File, to: string, onProgress?: Progress): Promise<BlobMeta> {
  const buffer = await decodeAudio(file, onProgress);
  onProgress?.(60);
  const blob = await encodeBuffer(buffer, to);
  onProgress?.(95);
  return { blob, name: safeName(file.name, to) };
}

export async function encodeBuffer(buffer: AudioBuffer, to: string): Promise<Blob> {
  const ch = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c));
  let blob: Blob;
  switch (to) {
    case 'wav': blob = encodeWav(buffer); break;
    case 'mp3': blob = await encodeMp3(buffer); break;
    case 'flac': blob = new Blob([encodeFlac(ch, buffer.sampleRate) as BlobPart], { type: 'audio/flac' }); break;
    case 'aiff': blob = new Blob([encodeAiff(ch, buffer.sampleRate) as BlobPart], { type: 'audio/aiff' }); break;
    case 'au': blob = new Blob([encodeAu(ch, buffer.sampleRate) as BlobPart], { type: 'audio/basic' }); break;
    default: throw new Error('unsupported_target');
  }
  return blob;
}
