import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { beforeEach, expect, it } from 'vitest';
import type { ImageStore } from '../server/images';
import { deleteUnusedPhotos, photoFile, photoFiles, readPhoto, savePhoto } from '../server/photos';
import * as schema from '../server/schema';
import { saveWebsite } from '../server/website';
import { NOW } from './helpers';

const db = drizzle(env.DB, { schema });
beforeEach(() => db.delete(schema.website));

/** Only the parts of a JPEG that say how big it is. */
function jpeg(w: number, h: number) {
  const size = [h >> 8, h & 255, w >> 8, w & 255];
  const start = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1];
  return new File([new Uint8Array([...start, 0xff, 0xc0, 0, 11, 8, ...size, 1, 1, 0x11, 0])], 'photo.jpg');
}

function store() {
  const files = new Map<string, Date>();
  const images: ImageStore = {
    put: async key => void files.set(key, NOW),
    get: async () => null,
    delete: async keys => keys.forEach(key => files.delete(key)),
    list: async prefix =>
      [...files].filter(([key]) => key.startsWith(prefix)).map(([key, storedAt]) => ({ key, storedAt })),
  };
  return { files, images };
}

it('takes only JPEGs of the sizes the editor makes', async () => {
  const read = await readPhoto([jpeg(1920, 1080), jpeg(480, 270)]);
  expect(read?.map(({ w, h }) => [w, h])).toEqual([
    [480, 270],
    [1920, 1080],
  ]);
  const bad = [
    [],
    ['text'],
    [jpeg(1921, 10)],
    [jpeg(10, 0)],
    [jpeg(480, 9), jpeg(480, 9)],
    [new File(['<svg/>'], 'x')],
  ];
  for (const files of [...bad, [1, 2, 3, 4, 5].map(w => jpeg(w, 1))]) expect(await readPhoto(files)).toBeUndefined();
});

it('deletes photos a week after they were stored, unless the draft or the public page has them', async () => {
  const { files, images } = store();
  files.set('logo-1.png', NOW);
  const add = async () => ({
    src: await savePhoto(images, (await readPhoto([jpeg(480, 9), jpeg(960, 18)]))!),
    alt: '',
  });
  const [published, drafted, unused] = [await add(), await add(), await add()];
  expect(unused.src.img.src).toMatch(photoFile);
  expect(unused.src.sources.jpeg).toMatch(photoFiles);
  const page = (image: typeof unused) => ({
    description: 'A club.',
    sections: [{ kind: 'cover' as const, title: 'Hello', text: 'Come by.', image }],
  });
  await saveWebsite(db, page(published), 0, true);
  await saveWebsite(db, page(drafted), 1, false);
  await deleteUnusedPhotos(db, images, new Date(NOW.getTime() + 6 * 86_400_000));
  expect(files.size).toBe(7);
  await deleteUnusedPhotos(db, images, new Date(NOW.getTime() + 8 * 86_400_000));
  const left = [...files.keys()].map(key => `/images/${key}`);
  expect(left).toHaveLength(5);
  expect(left).toEqual(expect.arrayContaining([published.src.img.src, drafted.src.img.src]));
});
