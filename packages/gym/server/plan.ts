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

/** Answers whether it was added, which it isn't if the exercise is gone. */
export async function addPart(db: D1Database, date: string, { title, details, scoring }: PartInput) {
  const { exercise, measure } = scoringOf(scoring);
  return db
    .prepare(
      `INSERT INTO gym_part (local_date, title, details, exercise_id, measure)
       SELECT ?1, ?2, ?3, ?4, ${measureOf('?4', '?5')}
       WHERE ?4 IS NULL OR EXISTS (SELECT 1 FROM gym_exercise WHERE id = ?4) RETURNING id`,
    )
    .bind(date, title, details, exercise, measure)
    .first<number>('id');
}

/** What counts can't change once someone has logged a result, or it would no longer mean anything. */
export async function changePart(db: D1Database, part: number, { title, details, scoring }: PartInput) {
  const { exercise, measure } = scoringOf(scoring);
  const { meta } = await db
    .prepare(
      `UPDATE gym_part SET title = ?2, details = ?3, exercise_id = ?4, measure = ${measureOf('?4', '?5')}
       WHERE id = ?1 AND (?4 IS NULL OR EXISTS (SELECT 1 FROM gym_exercise WHERE id = ?4)) AND (
         (exercise_id IS ?4 AND measure IS ${measureOf('?4', '?5')})
         OR NOT EXISTS (SELECT 1 FROM gym_result WHERE part_id = ?1)
       )`,
    )
    .bind(part, title, details, exercise, measure)
    .run();
  return meta.changes > 0;
}

/** Only while nobody has logged a result on it. */
export async function removePart(db: D1Database, part: number) {
  const { meta } = await db
    .prepare(`DELETE FROM gym_part WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM gym_result WHERE part_id = ?1)`)
    .bind(part)
    .run();
  return meta.changes > 0;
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
