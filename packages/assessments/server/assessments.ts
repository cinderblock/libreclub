import { z } from 'zod';
import { measureKeys, measures, toStored, units, type Unit, type Values } from './measures';

/** What was measured on a day, whether someone typed it in or a scale sends it one day. */
export interface Entry {
  localDate: string;
  values: Values;
  unit: Unit;
  note: string;
}

export interface Assessment extends Entry {
  id: number;
  /** Who added it. */
  host: string | null;
}

const typed = z.object({
  date: z.iso.date('Pick a day.'),
  unit: z.enum(units, 'Pick pounds or kilograms.'),
  note: z.string().trim().max(2000, 'That’s too long. Keep it under 2,000 characters.'),
});

/** Reads the form, or says what's wrong with it. */
export function readEntry(
  form: Record<string, unknown>,
  today: string,
): { entry: Entry; problem?: undefined } | { entry?: undefined; problem: string } {
  const parsed = typed.safeParse(form);
  if (!parsed.success) return { problem: parsed.error.issues[0]!.message };
  const { date, unit, note } = parsed.data;
  if (date > today) return { problem: 'Pick today or an earlier day.' };
  const values: Values = {};
  for (const key of measureKeys) {
    const text = String(form[key] ?? '').trim();
    if (!text) continue;
    const { label, most } = measures[key];
    const number = Number(text);
    if (!(number > 0 && number <= most)) return { problem: `${label} has to be more than 0 and at most ${most}.` };
    values[key] = toStored(key, number, unit);
  }
  if (values.weight && values.muscle && values.muscle >= values.weight)
    return { problem: 'Muscle has to be less than weight. Check both numbers.' };
  if (!note && Object.keys(values).length === 0) return { problem: 'Enter at least one number, or a note.' };
  return { entry: { localDate: date, unit, note, values } };
}

/** Answers its id, or null if there's no such member. */
export const addAssessment = (db: D1Database, memberId: string, hostId: string, entry: Entry) =>
  db
    .prepare(
      `INSERT INTO assessment (member_id, host_id, local_date, measured, unit, note)
       SELECT id, ?2, ?3, ?4, ?5, ?6 FROM member WHERE id = ?1 RETURNING id`,
    )
    .bind(memberId, hostId, entry.localDate, JSON.stringify(entry.values), entry.unit, entry.note)
    .first<number>('id');

/** Answers whether it was still there. */
export async function changeAssessment(db: D1Database, memberId: string, id: number, entry: Entry) {
  const { meta } = await db
    .prepare(
      `UPDATE assessment SET local_date = ?3, measured = ?4, unit = ?5, note = ?6 WHERE id = ?1 AND member_id = ?2`,
    )
    .bind(id, memberId, entry.localDate, JSON.stringify(entry.values), entry.unit, entry.note)
    .run();
  return meta.changes > 0;
}

export async function removeAssessment(db: D1Database, memberId: string, id: number) {
  await db.prepare(`DELETE FROM assessment WHERE id = ? AND member_id = ?`).bind(id, memberId).run();
}

/** All of a member's, newest first. */
export async function assessmentsOf(db: D1Database, memberId: string): Promise<Assessment[]> {
  const { results } = await db
    .prepare(
      `SELECT a.id, a.local_date AS localDate, a.measured, a.unit, a.note, u.name AS host
       FROM assessment a LEFT JOIN auth_user u ON u.id = a.host_id
       WHERE a.member_id = ? ORDER BY a.local_date DESC, a.id DESC`,
    )
    .bind(memberId)
    .all<Omit<Assessment, 'values'> & { measured: string }>();
  return results.map(({ measured, ...row }) => ({ ...row, values: JSON.parse(measured) as Values }));
}

export const hasAny = async (db: D1Database, memberId: string) =>
  Boolean(await db.prepare(`SELECT 1 FROM assessment WHERE member_id = ? LIMIT 1`).bind(memberId).first());

/** The unit used last, which is likely the one the club's scale shows. */
export const usualUnit = async (db: D1Database): Promise<Unit> =>
  (await db.prepare(`SELECT unit FROM assessment ORDER BY id DESC LIMIT 1`).first<Unit>('unit')) ?? 'lb';

export interface Person {
  id: string;
  name: string;
  /** When they were last assessed. */
  last: string | null;
}

export async function everyone(db: D1Database): Promise<Person[]> {
  const { results } = await db
    .prepare(
      `SELECT m.id, u.name, max(a.local_date) AS last FROM member m JOIN auth_user u ON u.id = m.id
       LEFT JOIN assessment a ON a.member_id = m.id GROUP BY m.id ORDER BY u.name COLLATE NOCASE`,
    )
    .all<Person>();
  return results;
}
