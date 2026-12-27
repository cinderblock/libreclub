/** Logging results and comparing them. */
import { score, type Measure, type Performance, type Unit } from './scoring';

export interface Result extends Performance {
  id: number;
  localDate: string;
  scaled: boolean;
  note: string;
  score: number;
}

/** For SQL: the columns of a result `r`, in the shape above. SQLite has no booleans, so `scaled` is fixed by `toResult`. */
export const resultColumns = `r.id, r.local_date AS localDate, r.measure, r.grams, r.reps, r.rounds, r.meters,
  r.milliseconds, r.scaled, r.note, r.score`;

export const toResult = <T extends Result>(row: T): T => ({ ...row, scaled: Boolean(row.scaled) });

/** For SQL: best first. What was done as written always ranks above what was scaled. */
export const bestFirst = 'r.scaled, r.score DESC';

/** What logging did: `best` beats everything they'd logged on the exercise, and `first` had nothing to beat. */
export type Logged = 'logged' | 'first' | 'best';

export interface Entry {
  done: Performance;
  scaled: boolean;
  note: string;
}

/** Where a result belongs: a part of a day's workout, or an exercise on any day. */
export type Target = { part: number } | { exercise: number; date: string };

/**
 * Saves a result, or answers undefined if there's nothing to log it on. Logging the same part again replaces it.
 * `unit` is remembered for next time.
 */
export async function logResult(
  db: D1Database,
  memberId: string,
  target: Target,
  { done, scaled, note }: Entry,
  today: string,
  unit?: Unit,
): Promise<Logged | undefined> {
  const values = [
    memberId,
    JSON.stringify({ ...done, scaled: scaled ? 1 : 0, note, score: score(done) }),
    today,
    done.measure,
  ];
  const columns = `member_id, part_id, exercise_id, local_date, measure, grams, reps, rounds, meters, milliseconds,
    scaled, note, score`;
  const fields = `?2 ->> 'grams', ?2 ->> 'reps', ?2 ->> 'rounds', ?2 ->> 'meters', ?2 ->> 'milliseconds',
    ?2 ->> 'scaled', ?2 ->> 'note', ?2 ->> 'score'`;
  const save =
    'part' in target
      ? db
          .prepare(
            `INSERT INTO gym_result (${columns})
             SELECT ?1, p.id, p.exercise_id, p.local_date, p.measure, ${fields} FROM gym_part p
             WHERE p.id = ?5 AND p.measure = ?4 AND p.local_date <= ?3
             ON CONFLICT (part_id, member_id) DO UPDATE SET measure = excluded.measure, grams = excluded.grams,
               reps = excluded.reps, rounds = excluded.rounds, meters = excluded.meters,
               milliseconds = excluded.milliseconds, scaled = excluded.scaled, note = excluded.note,
               score = excluded.score
             RETURNING id`,
          )
          .bind(...values, target.part)
      : db
          .prepare(
            `INSERT INTO gym_result (${columns})
             SELECT ?1, NULL, e.id, ?6, e.measure, ${fields} FROM gym_exercise e
             WHERE e.id = ?5 AND e.measure = ?4 AND ?6 <= ?3
             RETURNING id`,
          )
          .bind(...values, target.exercise, target.date);
  // Sent together, so another of their results can't slip in between. The part or exercise finds the one just saved.
  const mine = 'part' in target ? `r.part_id = ?2` : `r.id = last_insert_rowid()`;
  const [saved, compared] = await db.batch([
    save,
    db
      .prepare(
        `SELECT count(o.id) AS others, count(o.id) FILTER (WHERE (o.scaled, -o.score) <= (r.scaled, -r.score)) AS better
         FROM gym_result r JOIN gym_result o ON o.exercise_id = r.exercise_id AND o.member_id = r.member_id AND o.id <> r.id
         WHERE ${mine} AND r.member_id = ?1`,
      )
      .bind(memberId, ...('part' in target ? [target.part] : [])),
    ...(unit
      ? [
          db
            .prepare(
              `INSERT INTO gym_profile (member_id, unit) VALUES (?1, ?2)
               ON CONFLICT (member_id) DO UPDATE SET unit = excluded.unit`,
            )
            .bind(memberId, unit),
        ]
      : []),
  ]);
  if (!saved!.results.length) return undefined;
  const { others, better } = compared!.results[0] as { others: number; better: number };
  if (better) return 'logged';
  return others ? 'best' : 'first';
}

export async function removeResult(db: D1Database, memberId: string, id: number) {
  await db.prepare(`DELETE FROM gym_result WHERE id = ? AND member_id = ?`).bind(id, memberId).run();
}

export async function setSharing(db: D1Database, memberId: string, share: boolean) {
  await db
    .prepare(
      `INSERT INTO gym_profile (member_id, share_results) VALUES (?1, ?2)
       ON CONFLICT (member_id) DO UPDATE SET share_results = excluded.share_results`,
    )
    .bind(memberId, share ? 1 : 0)
    .run();
}

/** A member's choices. Until they log a weight, the unit is the one most people here use. */
export async function profile(db: D1Database, memberId: string): Promise<{ unit: Unit; shareResults: boolean }> {
  const row = await db
    .prepare(
      `SELECT coalesce(
           (SELECT unit FROM gym_profile WHERE member_id = ?1),
           (SELECT unit FROM gym_profile WHERE unit IS NOT NULL GROUP BY unit ORDER BY count(*) DESC, unit DESC LIMIT 1),
           'lb'
         ) AS unit,
         coalesce((SELECT share_results FROM gym_profile WHERE member_id = ?1), 0) AS shareResults`,
    )
    .bind(memberId)
    .first<{ unit: Unit; shareResults: number }>();
  return { unit: row!.unit, shareResults: Boolean(row!.shareResults) };
}

export interface Part {
  id: number;
  title: string;
  details: string;
  exerciseId: number | null;
  exercise: string | null;
  /** What to do, for an exercise that is a whole workout. */
  exerciseDetails: string | null;
  measure: Measure | null;
}

export async function partsOn(db: D1Database, date: string): Promise<Part[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.title, p.details, p.exercise_id AS exerciseId, e.name AS exercise, e.details AS exerciseDetails,
         p.measure
       FROM gym_part p LEFT JOIN gym_exercise e ON e.id = p.exercise_id WHERE p.local_date = ? ORDER BY p.id`,
    )
    .bind(date)
    .all<Part>();
  return results;
}

export interface Cycle {
  /** Which of its weeks this is, from 1. */
  week: number;
  weeks: number;
  /** What the member did in the weeks before. */
  earlier: { week: number; result: Result }[];
}

/** For each part of a day that repeats, by its id: where in the cycle the day is, and how the member did before. */
export async function cyclesOn(db: D1Database, date: string, memberId: string) {
  const { results } = await db
    .prepare(
      `SELECT now.id AS partId, o.local_date AS partDate, ${resultColumns}
       FROM gym_part now JOIN gym_part o ON o.cycle = now.cycle
       LEFT JOIN gym_result r ON r.part_id = o.id AND r.member_id = ?2 AND r.measure = now.measure
       WHERE now.local_date = ?1 ORDER BY o.local_date`,
    )
    .bind(date, memberId)
    .all<Result & { partId: number; partDate: string }>();
  const cycles: Record<number, Cycle> = {};
  for (const [partId, weeks] of Map.groupBy(results, row => row.partId))
    cycles[partId] = {
      week: weeks.findIndex(row => row.partDate === date) + 1,
      weeks: weeks.length,
      earlier: weeks.flatMap(({ partDate, ...row }, i) =>
        partDate < date && row.id !== null ? [{ week: i + 1, result: toResult(row) }] : [],
      ),
    };
  return cycles;
}

export interface Standing extends Result {
  partId: number;
  name: string;
  mine: boolean;
  /** Only this person and staff see it. */
  hidden: boolean;
}

/** Everyone's results for a day, best first. `hidden` counts the ones the viewer may not see, by part. */
export async function standings(db: D1Database, date: string, viewer: { id: string; staff: boolean }) {
  const { results } = await db
    .prepare(
      `SELECT ${resultColumns}, r.part_id AS partId, u.name, r.member_id = ?2 AS mine,
         NOT coalesce(g.share_results, 0) AS hidden
       FROM gym_part p JOIN gym_result r ON r.part_id = p.id JOIN auth_user u ON u.id = r.member_id
       LEFT JOIN gym_profile g ON g.member_id = r.member_id
       WHERE p.local_date = ?1 ORDER BY ${bestFirst}, r.id`,
    )
    .bind(date, viewer.id)
    .all<Standing>();
  const shown: Standing[] = [];
  const hidden: Record<number, number> = {};
  for (const row of results) {
    if (viewer.staff || row.mine || !row.hidden)
      shown.push({ ...toResult(row), mine: Boolean(row.mine), hidden: Boolean(row.hidden) });
    else hidden[row.partId] = (hidden[row.partId] ?? 0) + 1;
  }
  return { shown, hidden };
}

export interface Exercise {
  id: number;
  name: string;
  measure: Measure;
  details: string;
}

/** Everything a member logged on one exercise, newest first. */
export async function history(db: D1Database, memberId: string, exercise: number): Promise<Result[]> {
  const { results } = await db
    .prepare(
      `SELECT ${resultColumns} FROM gym_result r WHERE r.member_id = ? AND r.exercise_id = ?
       ORDER BY r.local_date DESC, r.id DESC`,
    )
    .bind(memberId, exercise)
    .all<Result>();
  return results.map(toResult);
}

export const beats = (a: Result, b: Result) => (a.scaled === b.scaled ? a.score > b.score : !a.scaled);

/** The results that were the best so far when they happened. The first one doesn't count: it had nothing to beat. */
export function recordIds(newestFirst: Result[]): number[] {
  const found: number[] = [];
  let best: Result | undefined;
  for (const result of newestFirst.toReversed()) {
    if (best && beats(result, best)) found.push(result.id);
    if (!best || beats(result, best)) best = result;
  }
  return found;
}

/** The heaviest set at each number of reps, leaving out any that a heavier or equal set with more reps covers. */
export function heaviestSets(results: Result[]): Result[] {
  const kept: Result[] = [];
  const byReps = [...results].sort((a, b) => b.reps! - a.reps! || b.grams! - a.grams!);
  for (const set of byReps) if (!kept.length || set.grams! > kept.at(-1)!.grams!) kept.push(set);
  return kept.reverse();
}
