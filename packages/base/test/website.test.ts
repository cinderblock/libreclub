import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { beforeEach, describe, expect, it } from 'vitest';
import { starter } from '../app/website-content';
import { newClub } from '../server/config';
import * as schema from '../server/schema';
import { saveSettings } from '../server/settings';
import type { Section, Website } from '../server/site';
import { loadDraft, loadWebsite, readWebsite, saveWebsite, serveHome, takeOffline } from '../server/website';

const db = drizzle(env.DB, { schema });

beforeEach(() => db.delete(schema.website));

const cover: Section = { kind: 'cover', title: 'Hello', text: 'Come by.' };
const page = (...sections: Section[]): Website => ({ description: 'A club.', sections: [cover, ...sections] });
const about: Section = { kind: 'text', id: 'about', title: 'About', paragraphs: ['One.'] };

describe('reading what an owner wrote', () => {
  const problem = (input: unknown, publishing = true) => {
    const read = readWebsite(input, publishing);
    return 'problem' in read ? read.problem : undefined;
  };

  it('tidies text, and drops what it doesn’t know', () => {
    const messy = {
      ...page({ ...about, title: '  About ', paragraphs: ['One\nline.', ' ', ''] }),
      sections: [
        { ...cover, video: 'x' },
        { ...about, title: '  About ', paragraphs: ['One\nline.', ' ', ''], video: 'x' },
      ],
    };
    expect(readWebsite(messy, true)).toEqual({ website: page({ ...about, paragraphs: ['One line.'] }) });
  });

  const photo = (name = '0b8e1c52-0000-4000-8000-000000000000') => {
    const at = `/images/photo-${name}`;
    return {
      src: {
        sources: { jpeg: `${at}-480.jpg 480w, ${at}-900.jpg 900w` },
        img: { src: `${at}-900.jpg`, w: 900, h: 600 },
      },
      alt: 'The rack',
    };
  };

  it('keeps photos stored here, and refuses any others', () => {
    const image = photo();
    const all = {
      ...page({ ...about, image }, { kind: 'photos', id: 'photos', title: 'Photos', photos: [image, image] }),
    };
    all.sections = [{ ...cover, image }, ...all.sections.slice(1)];
    expect(readWebsite(all, true)).toEqual({ website: all });
    const { src } = image;
    for (const bad of [
      { ...image, src: 'https://elsewhere.example/x.png' },
      { ...image, src: { ...src, img: { ...src.img, src: 'https://elsewhere.example/x.jpg' } } },
      { ...image, src: { ...src, sources: { jpeg: `${src.sources.jpeg}, https://elsewhere.example/x.jpg 1w` } } },
      { ...image, src: { ...src, img: { ...src.img, src: 'blob:https://club.test/1' } } },
      photo('../../secret'),
    ])
      expect(problem({ ...page(), sections: [{ ...cover, image: bad }] }, false)).toBeDefined();
  });

  it('lets a draft have blanks, but not a published page', () => {
    const start = starter(newClub);
    expect(problem(start, false)).toBeUndefined();
    expect(problem(start)).toEqual({ section: 1, message: 'Write something, or remove the section.' });
    expect(problem(page(about))).toBeUndefined();
    expect(problem({ ...page(about), description: ' ' })?.message).toContain('search results');
    const visit: Section = { kind: 'places', id: 'visit', title: 'Visit', places: [{ name: 'Hall', address: '1 St' }] };
    expect(problem(page(visit))).toBeUndefined();
    expect(problem(page({ ...visit, email: 'nobody' }))?.section).toBe(1);
    const empty: Section = { kind: 'photos', id: 'photos', title: 'Photos', photos: [] };
    expect(problem(page(empty), false)).toBeUndefined();
    expect(problem(page(empty))?.section).toBe(1);
  });

  it('refuses a page the editor can’t make', () => {
    expect(problem({ description: '', sections: [] }, false)).toBeDefined();
    expect(problem({ description: '', sections: [about] }, false)).toBeDefined();
    expect(problem(page(cover), false)).toBeDefined();
    expect(problem(page(about, about), false)).toBeDefined();
    expect(problem(page({ ...about, id: '"><script>' }), false)).toBeDefined();
  });
});

describe('a website', () => {
  it('stays off until it’s published, and keeps the draft when turned off', async () => {
    expect(await loadDraft(db)).toEqual({ version: 0, state: 'off' });
    expect(await saveWebsite(db, page(), 0, false)).toBe(1);
    expect(await loadWebsite(db)).toBeUndefined();
    expect(await saveWebsite(db, page(about), 1, true)).toBe(2);
    expect(await loadWebsite(db)).toEqual(page(about));
    expect(await loadDraft(db)).toMatchObject({ version: 2, state: 'live' });
    expect(await saveWebsite(db, page(), 2, false)).toBe(3);
    expect(await loadWebsite(db)).toEqual(page(about));
    expect(await loadDraft(db)).toMatchObject({ version: 3, state: 'changed' });
    await takeOffline(db);
    expect(await loadWebsite(db)).toBeUndefined();
    expect(await loadDraft(db)).toEqual({ draft: page(), version: 3, state: 'off' });
  });

  it('can be published right away', async () => {
    expect(await saveWebsite(db, page(), 0, true)).toBe(1);
    expect(await loadWebsite(db)).toEqual(page());
  });

  it('refuses a save from before someone else’s', async () => {
    await saveWebsite(db, page(), 0, false);
    expect(await saveWebsite(db, page(about), 0, true)).toBeUndefined();
    await saveWebsite(db, page(), 1, false);
    expect(await saveWebsite(db, page(about), 1, true)).toBeUndefined();
    expect(await loadDraft(db)).toEqual({ draft: page(), version: 2, state: 'off' });
  });
});

describe('the saved home page', () => {
  let renders = 0;
  /** Visits the home page. `during` happens while the page is being made. */
  async function visit(build = 'a', during?: () => Promise<unknown>, status = 200) {
    const saving: Promise<unknown>[] = [];
    const render = async () => {
      await during?.();
      return new Response(`page ${++renders}`, { status });
    };
    const response = await serveHome(env.DB, build, render, promise => saving.push(promise));
    await Promise.all(saving);
    return response.text();
  }

  it('is made once, and again after anything that changes it', async () => {
    renders = 0;
    await saveWebsite(db, page(), 0, true);
    expect([await visit(), await visit()]).toEqual(['page 1', 'page 1']);
    // A draft is nobody's business.
    await saveWebsite(db, page(about), 1, false);
    expect(await visit()).toBe('page 1');
    await saveWebsite(db, page(about), 2, true);
    expect([await visit(), await visit()]).toEqual(['page 2', 'page 2']);
    await saveSettings(db, newClub);
    expect([await visit(), await visit()]).toEqual(['page 3', 'page 3']);
    expect([await visit('b'), await visit('b')]).toEqual(['page 4', 'page 4']);
    await takeOffline(db);
    expect([await visit('b'), await visit('b')]).toEqual(['page 5', 'page 6']);
  });

  it('is never an old one, or an error', async () => {
    renders = 0;
    await saveWebsite(db, page(), 0, true);
    await visit('a', () => saveWebsite(db, page(about), 1, true));
    expect(await visit('a', undefined, 500)).toBe('page 2');
    expect([await visit(), await visit()]).toEqual(['page 3', 'page 3']);
  });
});
