import { eq, sql } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import { z } from 'zod';
import * as schema from './schema';
import type { Website } from './site';
import { photoFile, photoFiles } from './photos';
import { missing } from './website-check';

type Db = DrizzleD1Database<typeof schema>;

const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .regex(/^\P{Cc}*$/u, 'Keep it on one line.');

/** Line breaks inside a paragraph don't show on the page, so they become spaces. */
const prose = (max: number) =>
  z
    .string()
    .max(max, `Use ${max} characters or fewer.`)
    .transform(text => text.replace(/[\s\p{Cc}]+/gu, ' ').trim());

const list = <T extends z.ZodType>(item: T) => z.array(item).max(24, 'That’s more than fits here. Remove some.');

/** Part of the address of a section. The editor picks it. */
const id = z.string().regex(/^[a-z]+(-\d+)?$/);
const title = line(80);

const side = z.number().int().min(1).max(9999);
/** Only photos uploaded here, so a page never loads anything from elsewhere. */
const picture = z.object({
  src: z.object({
    sources: z.object({ jpeg: z.string().max(400).regex(photoFiles) }),
    img: z.object({ src: z.string().regex(photoFile), w: side, h: side }),
  }),
  alt: line(200),
});
const image = picture.optional();

const sectionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('cover'), title, text: prose(300), image }),
  z.object({
    kind: z.literal('text'),
    id,
    title,
    paragraphs: list(prose(2000)).transform(all => all.filter(Boolean)),
    image,
  }),
  z.object({ kind: z.literal('cards'), id, title, cards: list(z.object({ title, text: prose(600) })) }),
  z.object({ kind: z.literal('photos'), id, title, photos: list(picture) }),
  z.object({ kind: z.literal('schedule'), id, title, text: prose(600).optional() }),
  z.object({
    kind: z.literal('prices'),
    id,
    title,
    prices: list(z.object({ name: title, price: line(40), text: prose(300) })),
  }),
  z.object({
    kind: z.literal('places'),
    id,
    title,
    places: list(z.object({ name: title, address: line(200), phone: line(40).optional() })),
    email: line(200).optional(),
  }),
]);

/** What an owner can write. Blanks are fine until it's published. Anything unknown is dropped. */
const websiteSchema = z.object({
  description: prose(300),
  sections: z
    .array(sectionSchema)
    .max(20, 'A page can have 20 sections. Remove one first.')
    .refine(sections => sections.length > 0 && sections.every(({ kind }, i) => (kind === 'cover') === (i === 0)))
    .refine(sections => {
      const ids = sections.flatMap(section => (section.kind === 'cover' ? [] : [section.id]));
      return new Set(ids).size === ids.length;
    }),
});

export interface Problem {
  /** Which section to look at. Missing when it's about the whole page. */
  section?: number;
  message: string;
}

/** Reads what an owner sent. A draft can have blanks, and a published page can't. */
export function readWebsite(input: unknown, publishing: boolean): { website: Website } | { problem: Problem } {
  const parsed = websiteSchema.safeParse(input);
  if (!parsed.success) {
    const { path, message } = parsed.error.issues[0]!;
    return { problem: { section: typeof path[1] === 'number' ? path[1] : undefined, message } };
  }
  const website: Website = parsed.data;
  if (publishing) {
    for (const [section, content] of website.sections.entries()) {
      const message = missing(content);
      if (message) return { problem: { section, message } };
    }
    if (!website.description) return { problem: { message: 'Describe your club for search results.' } };
  }
  return { website };
}

/** What visitors see, or nothing while the website is off. */
export async function loadWebsite(db: Db): Promise<Website | undefined> {
  const [row] = await db.select({ published: schema.website.published }).from(schema.website);
  return row?.published ?? undefined;
}

/** `changed` means visitors see something older than the draft. */
export type WebsiteState = 'off' | 'live' | 'changed';

export async function loadDraft(db: Db): Promise<{ draft?: Website; version: number; state: WebsiteState }> {
  const { draft, version, published } = schema.website;
  const [row] = await db
    .select({
      draft,
      version,
      live: sql<number>`${published} IS NOT NULL`,
      same: sql<number>`${published} IS ${draft}`,
    })
    .from(schema.website);
  if (!row) return { version: 0, state: 'off' };
  return { draft: row.draft, version: row.version, state: !row.live ? 'off' : row.same ? 'live' : 'changed' };
}

/** Has the page made again the next time someone opens it. For anything that changes how it looks. */
export const remakeHome = { page: null, pageVersion: sql`${schema.website.pageVersion} + 1` };

/**
 * Saves the draft, and publishes it if asked. `version` is the one the owner started from, so two owners can't
 * overwrite each other's work. Returns the new version, or nothing if someone else saved in between.
 */
export async function saveWebsite(db: Db, draft: Website, version: number, publish: boolean) {
  const [row] = await db
    .insert(schema.website)
    .values({ id: 1, draft, published: publish ? draft : null })
    .onConflictDoUpdate({
      target: schema.website.id,
      set: {
        draft,
        version: sql`${schema.website.version} + 1`,
        ...(publish ? { published: draft, ...remakeHome } : {}),
      },
      setWhere: eq(schema.website.version, version),
    })
    .returning({ version: schema.website.version });
  return row?.version;
}

/** `/` goes to the schedule again. The draft stays. */
export async function takeOffline(db: Db) {
  await db.update(schema.website).set({ published: null, ...remakeHome });
}

/**
 * Answers a visit to the home page with the copy saved in the database, which skips starting most of the app.
 * `build` names this version of the code, because the page links to its scripts and styles. Without a copy it uses
 * `render`, and saves the result unless the website changed meanwhile.
 */
export async function serveHome(
  d1: D1Database,
  build: string,
  render: () => Promise<Response>,
  waitUntil: (promise: Promise<unknown>) => void,
): Promise<Response> {
  const saved = await d1
    .prepare(
      `SELECT page_version AS version, CASE WHEN page_build = ? THEN page END AS page
       FROM website WHERE published IS NOT NULL`,
    )
    .bind(build)
    .first<{ version: number; page: string | null }>();
  // Browsers ask again every time, so a change shows up right away.
  const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' };
  if (saved?.page) return new Response(saved.page, { headers });
  const response = await render();
  if (!saved || response.status !== 200) return response;
  const page = await response.text();
  waitUntil(
    d1
      .prepare(`UPDATE website SET page = ?, page_build = ? WHERE page_version = ? AND published IS NOT NULL`)
      .bind(page, build, saved.version)
      .run(),
  );
  return new Response(page, { headers });
}
