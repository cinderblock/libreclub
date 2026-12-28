/**
 * Packs: a number of sessions, or of something else a module offers, that a member can use up until a last day.
 *
 * Like a weekly limit, what's left is never stored. Each booking says which pack it came from, and they're counted
 * each time, so cancelling in time, or the club cancelling, gives it back without anything to repair.
 */
import modules from '#modules';
import type { Club } from './config';
import { longDate } from './time';

/** What a pack is for: the base's sessions, or a module's own kind. */
export interface PackKind {
  kind: string;
  /** What one of them is called. */
  words(words: Club['words']): { one: string; many: string };
  /** How many a pack has paid for so far. All of these are SQL: `pack` is a row, and `now` a time. */
  used(pack: string, now: string): string;
}

export const sessionPacks: PackKind = {
  kind: 'session',
  words: words => words.session,
  used: pack =>
    `(SELECT count(DISTINCT paid.session_id) FROM booking paid JOIN session covered ON covered.id = paid.session_id
      WHERE paid.pack_id = ${pack}.id AND covered.status = 'scheduled' AND (paid.status = 'booked' OR paid.counts = 1))`,
};

export const packKinds = (): PackKind[] => [sessionPacks, ...modules.flatMap(module => module.packs ?? [])];

/**
 * The id of the pack to use for something on `date`, or null without one. Of those with anything left, it's the one
 * that ends first. `member`, `date`, and `now` are SQL.
 */
export const packFor = ({ kind, used }: PackKind, member: string, date: string, now: string) =>
  `(SELECT pack.id FROM pack
    WHERE pack.member_id = ${member} AND pack.kind = '${kind}' AND (pack.ends_on IS NULL OR ${date} <= pack.ends_on)
      AND pack.uses > ${used('pack', now)}
    ORDER BY pack.ends_on IS NULL, pack.ends_on, pack.id LIMIT 1)`;

/** Whether members can only book this kind with a pack. For sessions, each member's weekly limit says so instead. */
export const needsPack = (kind: string) => `EXISTS (SELECT 1 FROM pack_rule WHERE kind = '${kind}')`;

export interface Pack {
  id: number;
  memberId: string;
  name: string;
  kind: string;
  uses: number;
  used: number;
  left: number;
  /** The last club-local day it's good for. Null for no end. */
  endsOn: string | null;
}

/** Someone's packs, or everyone's, with the ones that end first at the top. */
export async function packsOf(db: D1Database, member: string | null, now: Date): Promise<Pack[]> {
  const answers = await db.batch<Omit<Pack, 'left'>>(
    packKinds().map(({ kind, used }) =>
      db
        .prepare(
          // D1 refuses a time that nothing uses, and not every kind does.
          `SELECT id, member_id AS memberId, name, kind, uses, ends_on AS endsOn, ${used('pack', '?2')} AS used
           FROM pack WHERE kind = '${kind}' AND (?1 IS NULL OR member_id = ?1) AND ?2 IS NOT NULL
           ORDER BY ends_on IS NULL, ends_on, id`,
        )
        .bind(member, now.getTime()),
    ),
  );
  return answers.flatMap(({ results }) => results.map(row => ({ ...row, left: Math.max(0, row.uses - row.used) })));
}

/** Whether there's anything left to use on this club-local date. */
export const isUsable = ({ left, endsOn }: Pick<Pack, 'left' | 'endsOn'>, date: string) =>
  left > 0 && (endsOn === null || date <= endsOn);

export interface ShownPack extends Pack {
  /** What it's for, such as "classes". */
  unit: string;
  /** The same, even for a pack of one. */
  many: string;
  /** The last day, for reading. */
  until: string | null;
}

export const showPack = (pack: Pack, words: Club['words']): ShownPack => {
  const { one, many } = packKinds()
    .find(({ kind }) => kind === pack.kind)!
    .words(words);
  return { ...pack, unit: pack.uses === 1 ? one : many, many, until: pack.endsOn && longDate(pack.endsOn) };
};

/** What a member can still use, today or later. Of one kind, or of all. */
export async function usablePacks(
  db: D1Database,
  member: string,
  kind: string | null,
  { words, today }: { words: Club['words']; today: string },
  now: Date,
) {
  const packs = await packsOf(db, member, now);
  return packs
    .filter(pack => (kind === null || pack.kind === kind) && isUsable(pack, today))
    .map(pack => showPack(pack, words));
}

/** What a club offers, to give to members. */
export interface PackType {
  id: number;
  name: string;
  kind: string;
  uses: number;
  /** How long it's good for, from the day it's given. Null for no end. */
  days: number | null;
}

export async function packTypes(db: D1Database): Promise<PackType[]> {
  const { results } = await db
    .prepare(`SELECT id, name, kind, uses, days FROM pack_type ORDER BY kind <> 'session', kind, uses, id`)
    .all<PackType>();
  // A module may have been taken out since.
  const known = packKinds().map(({ kind }) => kind);
  return results.filter(({ kind }) => known.includes(kind));
}

/** Gives a member a pack. It has its own name and number, so changing what the club offers never changes it. */
export async function givePack(db: D1Database, type: number, member: string, endsOn: string | null, now: Date) {
  const { meta } = await db
    .prepare(
      `INSERT INTO pack (member_id, name, kind, uses, ends_on, created_at)
       SELECT m.id, t.name, t.kind, t.uses, ?3, ?4 FROM pack_type t JOIN member m ON m.id = ?2 WHERE t.id = ?1`,
    )
    .bind(type, member, endsOn, now.getTime())
    .run();
  return meta.changes > 0;
}

/** Changes a pack, but never to fewer than were used. */
export async function changePack(db: D1Database, id: number, uses: number, endsOn: string | null, now: Date) {
  const enough = packKinds()
    .map(({ kind, used }) => `(kind = '${kind}' AND ${used('pack', '?4')} <= ?2)`)
    .join(' OR ');
  const { meta } = await db
    .prepare(`UPDATE pack SET uses = ?2, ends_on = ?3 WHERE id = ?1 AND ?4 IS NOT NULL AND (${enough})`)
    .bind(id, uses, endsOn, now.getTime())
    .run();
  return meta.changes > 0;
}

/** Takes a pack back, unless some of it was used. */
export async function removePack(db: D1Database, id: number, now: Date) {
  const unused = packKinds()
    .map(({ kind, used }) => `(kind = '${kind}' AND ${used('pack', '?2')} = 0)`)
    .join(' OR ');
  const { meta } = await db
    .prepare(`DELETE FROM pack WHERE id = ?1 AND ?2 IS NOT NULL AND (${unused})`)
    .bind(id, now.getTime())
    .run();
  return meta.changes > 0;
}
