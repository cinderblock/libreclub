import demoSite from '#demo';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { describe, expect, it } from 'vitest';
import { checkPasskeyDomain, newClub, parseDeployment, settingsSchema } from '../server/config';
import { R2ImageStore, readPng } from '../server/images';
import * as schema from '../server/schema';
import { loadClub, removeLogo, saveLogo, saveSettings } from '../server/settings';

const db = drizzle(env.DB, { schema });
const bucket = (env as unknown as { MEDIA: R2Bucket }).MEDIA;
const images = new R2ImageStore(bucket);
const club = { timeZone: 'UTC', demo: false };
const settings = { ...newClub, name: 'Test Club', color: '#123456' };

function png(width: number, height: number) {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

const pictures = (side: number) => ({ logo: png(side, side), icon: png(side, side), appIcon: png(side, side) });

const stored = async () => (await bucket.list()).objects.map(object => object.key).sort();

describe('club settings', () => {
  it('start with defaults, then keep what was saved', async () => {
    expect(await loadClub(db, club)).toMatchObject(newClub);
    await saveSettings(db, settings);
    await saveSettings(db, { ...settings, color: '#abcdef' });
    expect(await loadClub(db, club)).toMatchObject({ ...settings, color: '#abcdef', logo: null, icon: null });
  });

  it('are fixed in a demo', async () => {
    await saveSettings(db, settings);
    expect(await loadClub(db, { ...club, demo: true })).toMatchObject(demoSite.club);
  });

  it('keep the logo apart from the rest, and delete pictures no longer used', async () => {
    await saveLogo(db, images, await loadClub(db, club), pictures(10));
    await saveSettings(db, settings);
    const first = await loadClub(db, club);
    expect(await stored()).toEqual([first.appIcon, first.icon, first.logo]);

    await saveLogo(db, images, first, pictures(20));
    const second = await loadClub(db, club);
    expect(second).toMatchObject(settings);
    expect(second.logo).not.toBe(first.logo);
    expect(await stored()).toEqual([second.appIcon, second.icon, second.logo]);

    await removeLogo(db, images, second);
    expect(await loadClub(db, club)).toMatchObject({ ...settings, logo: null, icon: null, appIcon: null });
    expect(await stored()).toEqual([]);
  });

  it('refuse blanks, line breaks, and anything but a full hex color', () => {
    const ok = (change: object) => settingsSchema.safeParse({ ...settings, ...change }).success;
    expect(ok({ color: ' #ABCDEF ' })).toBe(true);
    expect(ok({ name: '  ' })).toBe(false);
    expect(ok({ name: 'Test\nBcc: someone@example.com' })).toBe(false);
    for (const color of ['red', '#abc', '#12345g', '#123456;}']) expect(ok({ color }), color).toBe(false);
  });
});

describe('pictures', () => {
  it('must be a PNG of a sensible size', async () => {
    const read = (bytes: Uint8Array<ArrayBuffer>) => readPng(new File([bytes], 'logo.png', { type: 'image/png' }));
    expect(await read(png(800, 240))).toBeDefined();
    expect(await read(png(5000, 10))).toBeUndefined();
    expect(await read(png(0, 10))).toBeUndefined();
    expect(await read(new TextEncoder().encode('<svg onload="alert(1)" xmlns="http://www.w3.org/2000/svg"/>'))).toBe(
      undefined,
    );
    expect(await readPng('not a file')).toBeUndefined();
  });
});

describe('deployment', () => {
  it('refuses settings it does not know, such as ones that moved into the app', () => {
    const good = { timeZone: 'UTC', passkeyDomain: 'example.com' };
    expect(parseDeployment(JSON.stringify(good))).toEqual({ ...good, demo: false });
    expect(() => parseDeployment(JSON.stringify({ ...good, name: 'Test Club' }))).toThrow();
    expect(() => parseDeployment(JSON.stringify({ timeZone: 'UTC' }))).toThrow();
  });

  it('refuses a passkey domain the site is not part of', () => {
    expect(() => checkPasskeyDomain('example.com', 'https://example.com')).not.toThrow();
    expect(() => checkPasskeyDomain('example.com', 'https://app.example.com')).not.toThrow();
    expect(() => checkPasskeyDomain('example.com', 'https://badexample.com')).toThrow('does not cover');
    expect(() => checkPasskeyDomain('app.example.com', 'https://example.com')).toThrow('does not cover');
  });
});
