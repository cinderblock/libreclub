type Size = [width: number, height: number];

/** The largest size that fits in the box. Photos never grow, because they would only blur. */
function fit(image: HTMLImageElement, [width, height]: Size, canGrow: boolean): Size {
  const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight, canGrow ? Infinity : 1);
  return [image.naturalWidth, image.naturalHeight].map(side => Math.max(1, Math.round(side * scale))) as Size;
}

/** Draws the picture in the middle of a canvas, which is clear unless it has a background. */
function toPng(image: HTMLImageElement, canvasSize: Size, drawn: Size, background?: string) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = canvasSize;
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, ...canvasSize);
  }
  context.drawImage(image, (canvasSize[0] - drawn[0]) / 2, (canvasSize[1] - drawn[1]) / 2, ...drawn);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The canvas gave no picture'))), 'image/png'),
  );
}

/** Makes a small logo and two square icons from any picture the browser can open. Rejects for anything else. */
export async function prepareLogo(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('The picture has no size');
    const canGrow = file.type === 'image/svg+xml';
    const logoSize = fit(image, [800, 240], canGrow);
    const icon = await toPng(image, [512, 512], fit(image, [512, 512], true));
    // iPhones paint clear parts black, and Android cuts the corners off, so this one is solid with room to spare.
    const appIcon = await toPng(image, [512, 512], fit(image, [320, 320], true), '#fff');
    return { logo: await toPng(image, logoSize, logoSize), icon, appIcon };
  } finally {
    URL.revokeObjectURL(url);
  }
}
