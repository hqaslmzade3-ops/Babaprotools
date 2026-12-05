// HEIC / HEIF decoding with libheif (WebAssembly, loaded on demand).
interface HeifImage {
  get_width(): number;
  get_height(): number;
  display(target: ImageData, cb: (d: ImageData | null) => void): void;
}

export async function decodeHeic(file: File): Promise<HTMLCanvasElement> {
  const mod = (await import('libheif-js/wasm-bundle')) as { default?: unknown };
  const libheif = (mod.default ?? mod) as { HeifDecoder: new () => { decode(b: Uint8Array): HeifImage[] } };
  let images: HeifImage[];
  try {
    images = new libheif.HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw new Error('image_decode_failed');
  }
  if (!images.length) throw new Error('image_decode_failed');
  const img = images[0];
  const canvas = document.createElement('canvas');
  canvas.width = img.get_width();
  canvas.height = img.get_height();
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas_unavailable');
  const data = ctx.createImageData(canvas.width, canvas.height);
  const filled = await new Promise<ImageData | null>((res) => img.display(data, res));
  if (!filled) throw new Error('image_decode_failed');
  ctx.putImageData(filled, 0, 0);
  return canvas;
}
