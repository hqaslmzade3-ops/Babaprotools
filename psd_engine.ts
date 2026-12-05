// Photoshop (PSD) reading with ag-psd: uses the flattened preview, or composites the visible layers.
export async function decodePsd(file: File): Promise<HTMLCanvasElement> {
  const { readPsd } = await import('ag-psd');
  const buf = await file.arrayBuffer();
  let psd;
  try {
    psd = readPsd(buf, { skipThumbnail: true });
  } catch {
    throw new Error('image_decode_failed');
  }
  const canvas = document.createElement('canvas');
  canvas.width = psd.width;
  canvas.height = psd.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas_unavailable');
  const flat = psd.canvas as HTMLCanvasElement | undefined;
  if (flat) {
    ctx.drawImage(flat, 0, 0);
    return canvas;
  }
  const draw = (layers: NonNullable<typeof psd.children>) => {
    for (const l of layers) {
      if (l.hidden) continue;
      if (l.children) draw(l.children);
      else if (l.canvas) {
        ctx.globalAlpha = l.opacity ?? 1;
        ctx.drawImage(l.canvas as HTMLCanvasElement, l.left ?? 0, l.top ?? 0);
      }
    }
    ctx.globalAlpha = 1;
  };
  if (!psd.children?.length) throw new Error('image_decode_failed');
  draw(psd.children);
  return canvas;
}
