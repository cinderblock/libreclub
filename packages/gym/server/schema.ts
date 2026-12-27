import { sql } from 'drizzle-orm';
import { check, index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { member } from '../../base/server/schema';
import { measures, units } from './scoring';

const now = sql`(unixepoch() * 1000)`;

/** Anything worth comparing over time: a lift, a run, or a whole workout people come back to. */
export const gymExercise = sqliteTable(
  'gym_exercise',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    name: text().notNull(),
    /** What counts. Fixed, because results of different kinds can't be compared. */
    measure: text({ enum: measures }).notNull(),
    /** For a whole workout, what to do. */
    details: text().notNull().default(''),
  },
  t => [uniqueIndex('gym_exercise_name_idx').on(sql`${t.name} COLLATE NOCASE`)],
);

/** One part of a day's workout, such as the warm-up or the main lift. */
export const gymPart = sqliteTable(
  'gym_part',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    /** Club-local date, YYYY-MM-DD. */
    localDate: text('local_date').notNull(),
    title: text().notNull(),
    details: text().notNull().default(''),
    exerciseId: integer('exercise_id').references(() => gymExercise.id),
    /** What counts, the same as the exercise's if it has one. Without it, there's nothing to log. */
    measure: text({ enum: measures }),
    /** The same for a part and its repeats in later weeks, so their results can be compared. */
    cycle: text(),
  },
  t => [
    index('gym_part_date_idx').on(t.localDate),
    index('gym_part_cycle_idx').on(t.cycle),
    index('gym_part_exercise_idx').on(t.exerciseId),
    check('gym_part_measure', sql`${t.exerciseId} IS NULL OR ${t.measure} IS NOT NULL`),
  ],
);

/** What someone did: in a day's workout, on an exercise at any time, or both. */
export const gymResult = sqliteTable(
  'gym_result',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    memberId: text('member_id')
      .notNull()
      .references(() => member.id, { onDelete: 'cascade' }),
    partId: integer('part_id').references(() => gymPart.id),
    exerciseId: integer('exercise_id').references(() => gymExercise.id),
    localDate: text('local_date').notNull(),
    measure: text({ enum: measures }).notNull(),
    grams: integer(),
    reps: integer(),
    rounds: integer(),
    meters: integer(),
    milliseconds: integer(),
    /** Done with less weight or easier movements than written. Ranked below those who did it as written. */
    scaled: integer({ mode: 'boolean' }).notNull().default(false),
    note: text().notNull().default(''),
    /** One number for comparing results of the same kind. Higher is better. See scoring.ts. */
    score: real().notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().default(now),
  },
  t => [
    uniqueIndex('gym_result_part_idx').on(t.partId, t.memberId),
    index('gym_result_exercise_idx').on(t.exerciseId, t.memberId),
    index('gym_result_member_idx').on(t.memberId),
    check('gym_result_about', sql`${t.partId} IS NOT NULL OR ${t.exerciseId} IS NOT NULL`),
  ],
);

/** A member's choices. Without a row, results are private. */
export const gymProfile = sqliteTable('gym_profile', {
  memberId: text('member_id')
    .primaryKey()
    .references(() => member.id, { onDelete: 'cascade' }),
  /** The unit they last logged a weight in. */
  unit: text({ enum: units }),
  /** Whether other members see their results on leaderboards. Staff always do. */
  shareResults: integer('share_results', { mode: 'boolean' }).notNull().default(false),
});
