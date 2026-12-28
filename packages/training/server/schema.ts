import { check, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import { member, pack } from '../../base/server/schema';

/** How each host gives training. Every one decides for themselves. */
export const trainingCoach = sqliteTable(
  'training_coach',
  {
    memberId: text('member_id')
      .primaryKey()
      .references(() => member.id, { onDelete: 'cascade' }),
    /** Whether members can book it at all. */
    offers: integer({ mode: 'boolean' }).notNull().default(false),
    minutes: integer().notNull().default(60),
    /** How many can come together. */
    mostPeople: integer('most_people').notNull().default(1),
    /** Whether they say yes to each one first. */
    asksFirst: integer('asks_first', { mode: 'boolean' }).notNull().default(true),
    /** How long ahead it has to be booked. */
    noticeHours: integer('notice_hours').notNull().default(24),
    /** Anything members should know. */
    note: text().notNull().default(''),
  },
  t => [check('training_coach_numbers', sql`${t.minutes} > 0 AND ${t.mostPeople} > 0 AND ${t.noticeHours} >= 0`)],
);

/** When a host can give training, every week. */
export const trainingHours = sqliteTable(
  'training_hours',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    coachId: text('coach_id')
      .notNull()
      .references(() => trainingCoach.memberId, { onDelete: 'cascade' }),
    /** ISO weekday, Monday = 1. */
    weekday: integer().notNull(),
    /** Minutes past midnight on the club's clock. */
    starts: integer().notNull(),
    ends: integer().notNull(),
  },
  t => [index('training_hours_coach_idx').on(t.coachId), check('training_hours_order', sql`${t.starts} < ${t.ends}`)],
);

export const trainingDayOff = sqliteTable(
  'training_day_off',
  {
    coachId: text('coach_id')
      .notNull()
      .references(() => trainingCoach.memberId, { onDelete: 'cascade' }),
    /** Club-local date, YYYY-MM-DD. */
    localDate: text('local_date').notNull(),
  },
  t => [primaryKey({ columns: [t.coachId, t.localDate] })],
);

export const trainingBooking = sqliteTable(
  'training_booking',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    coachId: text('coach_id')
      .notNull()
      .references(() => member.id, { onDelete: 'cascade' }),
    memberId: text('member_id')
      .notNull()
      .references(() => member.id, { onDelete: 'cascade' }),
    localDate: text('local_date').notNull(),
    startsAt: integer('starts_at', { mode: 'timestamp_ms' }).notNull(),
    endsAt: integer('ends_at', { mode: 'timestamp_ms' }).notNull(),
    /** Including the member who booked it. */
    people: integer().notNull(),
    /** What the member wrote to the host. */
    note: text().notNull().default(''),
    /** `asked` holds the time until the host answers. */
    status: text({ enum: ['asked', 'booked', 'declined', 'cancelled'] }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    changedAt: integer('changed_at', { mode: 'timestamp_ms' }),
    /** The pack it came from. Null when they pay for it some other way. */
    packId: integer('pack_id').references(() => pack.id, { onDelete: 'set null' }),
    /** The member cancelled after the club's cutoff, so it still counts toward the pack. */
    counts: integer({ mode: 'boolean' }).notNull().default(false),
  },
  t => [
    index('training_booking_coach_idx').on(t.coachId, t.startsAt),
    index('training_booking_member_idx').on(t.memberId, t.startsAt),
    index('training_booking_pack_idx').on(t.packId),
  ],
);
