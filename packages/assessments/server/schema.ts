import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { member } from '../../base/server/schema';
import { units, type Values } from './measures';

/** What a host measured and wrote down about a member on one day. */
export const assessment = sqliteTable(
  'assessment',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    memberId: text('member_id')
      .notNull()
      .references(() => member.id, { onDelete: 'cascade' }),
    /** Who added it. */
    hostId: text('host_id').references(() => member.id, { onDelete: 'set null' }),
    /** Club-local date, YYYY-MM-DD. */
    localDate: text('local_date').notNull(),
    measured: text({ mode: 'json' }).$type<Values>().notNull(),
    /** What the weights were entered in. */
    unit: text({ enum: units }).notNull(),
    /** The member sees it too. */
    note: text().notNull().default(''),
    /** When the test was, if this came from the scale's sheet: YYYYMMDDHHMMSS, by the scale's clock. */
    scan: text(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  t => [
    index('assessment_member_idx').on(t.memberId, t.localDate),
    // The member and a host can both scan the same sheet.
    uniqueIndex('assessment_scan_idx').on(t.memberId, t.scan),
  ],
);
