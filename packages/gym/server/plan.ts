/** What staff write: the workout for each day, and the exercises results are compared on. */
import { z } from 'zod';
import { measures, type Measure } from './scoring';

const id = z.coerce.number().int().positive();
const details = z.string().trim().max(4000, 'That’s too long. Keep it under 4,000 characters.');

export const partSchema = z.object({
  title: z.string().trim().min(1, 'Enter a title.').max(80),
  details,
  /** `exercise:3`, a measure, or `none` when there's nothing to log. */
  scoring: z
    .literal('none')
    .or(z.enum(measures))
    .or(z.templateLiteral(['exercise:', z.number().int().positive()])),
});
export type PartInput = z.infer<typeof partSchema>;

/** How many weeks in a row to do it, counting the first. */
export const weeksSchema = z.coerce
  .number('Enter how many weeks.')
  .int('Enter a whole number of weeks.')
  .min(1, 'Enter at least 1 week.')
  .max(26, 'Enter 26 weeks or fewer.');

export const exerciseSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(80),
  details,
});

export const newExerciseSchema = exerciseSchema.extend({ measure: z.enum(measures, 'Pick what counts.') });

export const readId = (value: unknown) => id.safeParse(value).data;

const scoringOf = (scoring: PartInput['scoring']) =>
  scoring.startsWith('exercise:')
    ? { exercise: Number(scoring.slice('exercise:'.length)), measure: null }
    : { exercise: null, measure: scoring === 'none' ? null : (scoring as Measure) };

/** For SQL: what counts, given an exercise and a measure of which at most one is set. */
const measureOf = (exercise: string, measure: string) =>
  `coalesce((SELECT measure FROM gym_exercise WHERE id = ${exercise}), ${measure})`;

/**
 * Adds it to a day, and to the same day of the weeks after for as long as it repeats. Answers the first one's id, or
 * null if the exercise is gone.
 */
export async function addPart(db: D1Database, date: string, { title, details, scoring }: PartInput, weeks = 1) {
  const { exercise, measure } = scoringOf(scoring);
  const first = Temporal.PlainDate.from(date);
  const dates = Array.from({ length: weeks }, (_, i) => first.add({ weeks: i }).toString());
  return db
    .prepare(
      `INSERT INTO gym_part (local_date, title, details, exercise_id, measure, cycle)
       SELECT value, ?2, ?3, ?4, ${measureOf('?4', '?5')}, ?6 FROM json_each(?1)
       WHERE ?4 IS NULL OR EXISTS (SELECT 1 FROM gym_exercise WHERE id = ?4) ORDER BY key RETURNING id`,
    )
    .bind(JSON.stringify(dates), title, details, exercise, measure, weeks > 1 ? crypto.randomUUID() : null)
    .first<number>('id');
}

/** For SQL: the part `?1`, and with `later`, its repeats in the weeks after. */
const chosen = (part: string, later: string) =>
  `(${part}.id = ?1 OR (${later} AND EXISTS (
    SELECT 1 FROM gym_part first
    WHERE first.id = ?1 AND first.cycle = ${part}.cycle AND first.local_date < ${part}.local_date)))`;

/**
 * What counts can't change once someone has logged a result, or it would no longer mean anything. With `later`,
 * either all of the weeks change or none do.
 */
export async function changePart(db: D1Database, part: number, { title, details, scoring }: PartInput, later = false) {
  const { exercise, measure } = scoringOf(scoring);
  const { meta } = await db
    .prepare(
      `UPDATE gym_part SET title = ?2, details = ?3, exercise_id = ?4, measure = ${measureOf('?4', '?5')}
       WHERE ${chosen('gym_part', '?6')} AND (?4 IS NULL OR EXISTS (SELECT 1 FROM gym_exercise WHERE id = ?4))
         AND NOT EXISTS (
           SELECT 1 FROM gym_part p JOIN gym_result r ON r.part_id = p.id
           WHERE ${chosen('p', '?6')} AND NOT (p.exercise_id IS ?4 AND p.measure IS ${measureOf('?4', '?5')}))`,
    )
    .bind(part, title, details, exercise, measure, later ? 1 : 0)
    .run();
  return meta.changes > 0;
}

/** Only while nobody has logged a result on it, or with `later`, on any of the weeks after. */
export async function removePart(db: D1Database, part: number, later = false) {
  const { meta } = await db
    .prepare(
      `DELETE FROM gym_part WHERE ${chosen('gym_part', '?2')} AND NOT EXISTS (
         SELECT 1 FROM gym_part p JOIN gym_result r ON r.part_id = p.id WHERE ${chosen('p', '?2')})`,
    )
    .bind(part, later ? 1 : 0)
    .run();
  return meta.changes > 0;
}

/** How many weeks are left, counting the one `date` is in, of whatever repeats that week. 1 if nothing does. */
export async function weeksLeft(db: D1Database, date: string) {
  const day = Temporal.PlainDate.from(date);
  const monday = day.subtract({ days: day.dayOfWeek - 1 });
  const last = await db
    .prepare(
      `SELECT max(o.local_date) AS last FROM gym_part p JOIN gym_part o ON o.cycle = p.cycle
       WHERE p.local_date >= ? AND p.local_date < ?`,
    )
    .bind(monday.toString(), monday.add({ weeks: 1 }).toString())
    .first<string | null>('last');
  return last ? Math.floor(monday.until(last, { largestUnit: 'days' }).days / 7) + 1 : 1;
}

/** Answers undefined if the name is taken. */
export async function addExercise(db: D1Database, { name, measure, details }: z.infer<typeof newExerciseSchema>) {
  const row = await db
    .prepare(`INSERT INTO gym_exercise (name, measure, details) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING id`)
    .bind(name, measure, details)
    .first<{ id: number }>();
  return row?.id;
}

/** Answers whether it was saved, which it isn't if the name is taken. */
export async function changeExercise(
  db: D1Database,
  exercise: number,
  { name, details }: z.infer<typeof exerciseSchema>,
) {
  const { meta } = await db
    .prepare(`UPDATE OR IGNORE gym_exercise SET name = ?2, details = ?3 WHERE id = ?1`)
    .bind(exercise, name, details)
    .run();
  return meta.changes > 0;
}

/** Only while no workout or result uses it. */
export async function removeExercise(db: D1Database, exercise: number) {
  const { meta } = await db
    .prepare(
      `DELETE FROM gym_exercise WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM gym_part WHERE exercise_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM gym_result WHERE exercise_id = ?1)`,
    )
    .bind(exercise)
    .run();
  return meta.changes > 0;
}
