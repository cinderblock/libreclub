/**
 * Photos on a club's website. The editor shrinks each one to a few sizes before it sends them, and they're stored under
 * a name nobody can guess. Saving the website deletes the ones it no longer has.
 */
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import type { ImageStore } from './images';
import { MAX_PHOTO_SIDE, PHOTO_WIDTHS } from './photo-sizes';
import * as schema from './schema';
import type { Sizes } from './site';

const MAX_BYTES = 3_000_000;
/** Long enough that nobody still has it in an editor they haven't saved. */
const KEEP_UNUSED = 7 * 86_400_000;

const key = String.raw`photo-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-\d{1,4}\.jpg`;
const file = String.raw`/images/${key}`;
export const photoKey = new RegExp(`^${key}$`);
export const photoFile = new RegExp(`^${file}$`);
export const photoFiles = new RegExp(`^${file} \\d{1,4}w(?:, ${file} \\d{1,4}w)*$`);

interface Jpeg {
  bytes: Uint8Array;
  w: number;
  h: number;
}

/** How big a JPEG is, from the first part of it that says. Undefined for anything else. */
function sizeOf(bytes: Uint8Array): { w: number; h: number } | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) return undefined;
  for (let at = 2; at + 9 < bytes.length;) {
    if (bytes[at] !== 0xff) return undefined;
    const marker = bytes[at + 1]!;
    // The frame's header. The four left out are tables that share its numbers.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { h: view.getUint16(at + 5), w: view.getUint16(at + 7) };
    at += 2 + view.getUint16(at + 2);
  }
  return undefined;
}

/** Reads the sizes of one photo. The editor makes them, so anything it wouldn't send is refused. */
export async function readPhoto(files: unknown[]): Promise<Jpeg[] | undefined> {
  if (files.length === 0 || files.length > PHOTO_WIDTHS.length) return undefined;
  const read: Jpeg[] = [];
  for (const sent of files) {
    if (!(sent instanceof File) || sent.size > MAX_BYTES) return undefined;
    const bytes = new Uint8Array(await sent.arrayBuffer());
    const size = sizeOf(bytes);
    if (!size || Math.min(size.w, size.h) < 1 || Math.max(size.w, size.h) > MAX_PHOTO_SIDE) return undefined;
    if (read.some(({ w }) => w === size.w)) return undefined;
    read.push({ bytes, ...size });
  }
  return read.sort((a, b) => a.w - b.w);
}

export async function savePhoto(images: ImageStore, sizes: Jpeg[]): Promise<Sizes> {
  const id = crypto.randomUUID();
  const keyFor = ({ w }: Jpeg) => `photo-${id}-${w}.jpg`;
  await Promise.all(sizes.map(size => images.put(keyFor(size), size.bytes)));
  const { w, h } = sizes.at(-1)!;
  return {
    sources: { jpeg: sizes.map(size => `/images/${keyFor(size)} ${size.w}w`).join(', ') },
    img: { src: `/images/${keyFor(sizes.at(-1)!)}`, w, h },
  };
}

/** Deletes photos that neither the draft nor the public page has. */
export async function deleteUnusedPhotos(db: DrizzleD1Database<typeof schema>, images: ImageStore, now: Date) {
  // Listed before the website is read, so one that was just saved can't look unused.
  const stored = await images.list('photo-');
  const { draft, published } = schema.website;
  const used = JSON.stringify(await db.select({ draft, published }).from(schema.website));
  const unused = stored.filter(
    ({ key, storedAt }) => now.getTime() - storedAt.getTime() > KEEP_UNUSED && !used.includes(key),
  );
  await images.delete(unused.map(({ key }) => key));
}
