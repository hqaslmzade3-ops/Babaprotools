// Minimal MPEG-1 Layer III encoder via lamejs, loaded lazily from local vendored copy.
// We implement encoding with lamejs bundled through npm CDN import to avoid adding a hard dependency.
// Uses dynamic import of esm.sh build cached by the browser.

let lameReady: Promise<LameGlobal> | null = null;

interface LameGlobal {
  Mp3Encoder: new (channels: number, sampleRate: number, kbps: number) => {
    encodeBuffer: (l: Int16Array, r?: Int16Array) => Int8Array;
    flush: () => Int8Array;
  };
}

interface LameWindow extends Window {
  lamejs?: LameGlobal;
}

function loadLame(): Promise<LameGlobal> {
  if (lameReady) return lameReady;
  lameReady = new Promise<LameGlobal>((resolve, reject) => {
    const w = window as LameWindow;
    if (w.lamejs) return resolve(w.lamejs);
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js';
    s.onload = () => (w.lamejs ? resolve(w.lamejs) : reject(new Error('lame_load_failed')));
    s.onerror = () => reject(new Error('lame_load_failed'));
    document.head.appendChild(s);
  });
  return lameReady;
}

export async function encodeMp3(buffer: AudioBuffer): Promise<Blob> {
  const lame = await loadLame();
  const kbps = 192;
  const channels = Math.min(2, buffer.numberOfChannels);
  const encoder = new lame.Mp3Encoder(channels, buffer.sampleRate, kbps);
  const left = floatTo16(buffer.getChannelData(0));
  const right = channels > 1 ? floatTo16(buffer.getChannelData(1)) : undefined;
  const blockSize = 1152 * 8;
  const chunks: BlobPart[] = [];
  for (let i = 0; i < left.length; i += blockSize) {
    const l = left.subarray(i, i + blockSize);
    const r = right?.subarray(i, i + blockSize);
    const encoded = channels > 1 ? encoder.encodeBuffer(l, r) : encoder.encodeBuffer(l);
    if (encoded.length) chunks.push(new Uint8Array(encoded.buffer as ArrayBuffer, encoded.byteOffset, encoded.length));
  }
  const end = encoder.flush();
  if (end.length) chunks.push(new Uint8Array(end.buffer as ArrayBuffer, end.byteOffset, end.length));
  return new Blob(chunks, { type: 'audio/mpeg' });
}

function floatTo16(f32: Float32Array): Int16Array {
  const out = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) {
    const s = Math.max(-1, Math.min(1, f32[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}
