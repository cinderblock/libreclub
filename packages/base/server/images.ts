export interface ImageStore {
  put(key: string, picture: Uint8Array): Promise<void>;
  get(key: string): Promise<ReadableStream | null>;
  delete(keys: string[]): Promise<void>;
  /** Every picture whose key starts this way, with when it was stored. */
  list(prefix: string): Promise<{ key: string; storedAt: Date }[]>;
}

export const typeOf = (key: string) => (key.endsWith('.jpg') ? 'image/jpeg' : 'image/png');

export class R2ImageStore implements ImageStore {
  constructor(private readonly bucket: R2Bucket) {}

  async put(key: string, picture: Uint8Array) {
    await this.bucket.put(key, picture, { httpMetadata: { contentType: typeOf(key) } });
  }

  async get(key: string) {
    return (await this.bucket.get(key))?.body ?? null;
  }

  async delete(keys: string[]) {
    // As many as it takes at once.
    for (let i = 0; i < keys.length; i += 1000) await this.bucket.delete(keys.slice(i, i + 1000));
  }

  async list(prefix: string) {
    const found: { key: string; storedAt: Date }[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.bucket.list({ prefix, cursor });
      found.push(...page.objects.map(({ key, uploaded }) => ({ key, storedAt: uploaded })));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return found;
  }
}

const MAX_BYTES = 2_000_000;
const MAX_SIDE = 1024;
const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The settings page turns whatever was picked into a small PNG, so nothing else is accepted. */
export async function readPng(file: unknown): Promise<Uint8Array | undefined> {
  if (!(file instanceof File) || file.size > MAX_BYTES || file.size < 24) return undefined;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (signature.some((byte, i) => bytes[i] !== byte)) return undefined;
  const view = new DataView(bytes.buffer);
  const sides = [view.getUint32(16), view.getUint32(20)];
  return sides.every(side => side > 0 && side <= MAX_SIDE) ? bytes : undefined;
}
