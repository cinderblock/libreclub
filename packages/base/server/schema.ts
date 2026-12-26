import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { ClubSettings } from './config';

const now = sql`(unixepoch() * 1000)`;
const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });

// Sign-in tables, in the shape better-auth expects. They are prefixed because "session" on its own
// means a scheduled session everywhere else in LibreClub.

export const authUser = sqliteTable('auth_user', {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text(),
  createdAt: timestamp('created_at').notNull().default(now),
  updatedAt: timestamp('updated_at').notNull().default(now),
});

const authUserId = () =>
  text('user_id')
    .notNull()
    .references(() => authUser.id, { onDelete: 'cascade' });

export const authSession = sqliteTable(
  'auth_session',
  {
    id: text().primaryKey(),
    expiresAt: timestamp('expires_at').notNull(),
    token: text().notNull().unique(),
    createdAt: timestamp('created_at').notNull().default(now),
    updatedAt: timestamp('updated_at').notNull().default(now),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: authUserId(),
  },
  t => [index('auth_session_user_idx').on(t.userId)],
);

export const authAccount = sqliteTable(
  'auth_account',
  {
    id: text().primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: authUserId(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text(),
    password: text(),
    createdAt: timestamp('created_at').notNull().default(now),
    updatedAt: timestamp('updated_at').notNull().default(now),
  },
  t => [index('auth_account_user_idx').on(t.userId)],
);

export const authVerification = sqliteTable(
  'auth_verification',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull().default(now),
    updatedAt: timestamp('updated_at').notNull().default(now),
  },
  t => [index('auth_verification_identifier_idx').on(t.identifier)],
);

export const authPasskey = sqliteTable(
  'auth_passkey',
  {
    id: text().primaryKey(),
    name: text(),
    publicKey: text('public_key').notNull(),
    userId: authUserId(),
    credentialID: text('credential_id').notNull().unique(),
    counter: integer().notNull(),
    deviceType: text('device_type').notNull(),
    backedUp: integer('backed_up', { mode: 'boolean' }).notNull(),
    transports: text(),
    createdAt: timestamp('created_at').default(now),
    aaguid: text(),
  },
  t => [index('auth_passkey_user_idx').on(t.userId)],
);

export const authRateLimit = sqliteTable('auth_rate_limit', {
  id: text().primaryKey(),
  key: text().notNull().unique(),
  count: integer().notNull(),
  lastRequest: integer('last_request').notNull(),
});

export const roles = ['owner', 'staff', 'member'] as const;
export type Role = (typeof roles)[number];

export const member = sqliteTable('member', {
  id: text()
    .primaryKey()
    .references(() => authUser.id, { onDelete: 'cascade' }),
  role: text({ enum: roles }).notNull().default('member'),
  /** Whether other members see this person's name on a session's list. Staff always do. */
  showOnLists: integer('show_on_lists', { mode: 'boolean' }).notNull().default(false),
  createdAt: timestamp('created_at').notNull().default(now),
});

/** What an owner has set about the club. A single row, missing until the first change. */
export const clubSettings = sqliteTable(
  'club_settings',
  {
    id: integer().primaryKey(),
    name: text().notNull(),
    color: text().notNull(),
    words: text({ mode: 'json' }).$type<ClubSettings['words']>().notNull(),
    logo: text(),
    icon: text(),
  },
  t => [check('club_settings_single', sql`${t.id} = 1`)],
);

/** A weekly series. Real sessions are created from it a few weeks ahead. */
export const sessionTemplate = sqliteTable(
  'session_template',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    title: text().notNull(),
    hostId: text('host_id').references(() => member.id, { onDelete: 'set null' }),
    capacity: integer().notNull(),
    /** ISO weekdays, Monday = 1. */
    weekdays: text({ mode: 'json' }).$type<number[]>().notNull(),
    /** Wall-clock time at the club, HH:MM. */
    startTime: text('start_time').notNull(),
    durationMinutes: integer('duration_minutes').notNull(),
    /** Club-local dates, YYYY-MM-DD. */
    startsOn: text('starts_on').notNull(),
    endsOn: text('ends_on'),
    createdAt: timestamp('created_at').notNull().default(now),
  },
  t => [check('session_template_capacity', sql`${t.capacity} > 0`)],
);

export const session = sqliteTable(
  'session',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    templateId: integer('template_id').references(() => sessionTemplate.id),
    title: text().notNull(),
    hostId: text('host_id').references(() => member.id, { onDelete: 'set null' }),
    capacity: integer().notNull(),
    /** Club-local date, YYYY-MM-DD. */
    localDate: text('local_date').notNull(),
    startsAt: timestamp('starts_at').notNull(),
    endsAt: timestamp('ends_at').notNull(),
    status: text({ enum: ['scheduled', 'cancelled'] })
      .notNull()
      .default('scheduled'),
  },
  t => [
    uniqueIndex('session_template_date_idx').on(t.templateId, t.localDate),
    index('session_starts_at_idx').on(t.startsAt),
    check('session_capacity', sql`${t.capacity} > 0`),
  ],
);

export const booking = sqliteTable(
  'booking',
  {
    /** Also the waitlist order: lower is earlier. */
    id: integer().primaryKey({ autoIncrement: true }),
    sessionId: integer('session_id')
      .notNull()
      .references(() => session.id, { onDelete: 'cascade' }),
    memberId: text('member_id')
      .notNull()
      .references(() => member.id, { onDelete: 'cascade' }),
    status: text({ enum: ['booked', 'waitlisted', 'cancelled'] }).notNull(),
    createdAt: timestamp('created_at').notNull(),
    promotedAt: timestamp('promoted_at'),
    cancelledAt: timestamp('cancelled_at'),
  },
  t => [
    uniqueIndex('booking_active_idx')
      .on(t.sessionId, t.memberId)
      .where(sql`status <> 'cancelled'`),
    index('booking_session_status_idx').on(t.sessionId, t.status),
    index('booking_member_idx').on(t.memberId),
  ],
);
