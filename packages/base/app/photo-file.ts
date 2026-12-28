import { MAX_PHOTO_SIDE, PHOTO_WIDTHS } from '../server/photo-sizes';
import type { Sizes } from '../server/site';

/** JPEG, because Safari can't make anything smaller. */
function toJpeg(image: HTMLImageElement, w: number, h: number) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  // Clear parts would turn black.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, w, h);
  context.drawImage(image, 0, 0, w, h);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The canvas gave no picture'))), 'image/jpeg', 0.82),
  );
}

export interface Shrunk {
  w: number;
  h: number;
  /** The smallest first. */
  files: Blob[];
}

/** Makes a few smaller sizes of any picture the browser can open. Rejects for anything else. */
export async function shrink(file: File): Promise<Shrunk> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth, naturalHeight } = image;
    if (!naturalWidth || !naturalHeight) throw new Error('The picture has no size');
    const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(naturalWidth, naturalHeight));
    const w = Math.max(1, Math.round(naturalWidth * scale));
    const heightAt = (width: number) => Math.max(1, Math.round((width * naturalHeight) / naturalWidth));
    const files: Blob[] = [];
    // One at a time, because a phone can run out of memory for canvases.
    for (const width of [...PHOTO_WIDTHS.filter(each => each < w), w])
      files.push(await toJpeg(image, width, heightAt(width)));
    return { w, h: heightAt(w), files };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Sends the sizes to the club's picture storage. */
export async function upload({ files }: Shrunk): Promise<Sizes> {
  const form = new FormData();
  for (const file of files) form.append('photo', file, 'photo.jpg');
  const response = await fetch('/manage/website/photo', { method: 'post', body: form });
  if (!response.ok) throw new Error(`Storing the photo answered ${response.status}`);
  return (await response.json()) as Sizes;
}

/** For a demo: the photo stays in this browser, until the page is closed. */
export function keepHere({ w, h, files }: Shrunk): Sizes {
  const src = URL.createObjectURL(files.at(-1)!);
  return { sources: {}, img: { src, w, h } };
}

/** The pictures among what was pasted or dropped. */
export const picturesIn = (transfer: DataTransfer | null) =>
  [...(transfer?.files ?? [])].filter(({ type }) => type.startsWith('image/'));

const typing = (target: EventTarget | null) => target instanceof Element && target.closest('input, textarea') !== null;

/**
 * Listens on the whole page for pictures that are pasted or dropped. `onPictures` gets what was under the pointer or
 * had the focus.
 */
export function listenForPictures(onPictures: (files: File[], target: Element | null) => void) {
  const elementOf = (target: EventTarget | null) => (target instanceof Element ? target : null);
  const paste = (event: ClipboardEvent) => {
    const files = picturesIn(event.clipboardData);
    // Text copied from a document can come with a picture of itself.
    if (!files.length || (typing(event.target) && event.clipboardData?.types.includes('text/plain'))) return;
    event.preventDefault();
    onPictures(files, elementOf(event.target));
  };
  const over = (event: DragEvent) => {
    // Without this, the browser would leave the page to open the file.
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
  };
  const drop = (event: DragEvent) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    onPictures(picturesIn(event.dataTransfer), elementOf(event.target));
  };
  document.addEventListener('paste', paste);
  document.addEventListener('dragover', over);
  document.addEventListener('drop', drop);
  return () => {
    document.removeEventListener('paste', paste);
    document.removeEventListener('dragover', over);
    document.removeEventListener('drop', drop);
  };
}
