import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { ClubSettings } from './config';
import type { Website } from './site';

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
  /** How long before a session to remind them. */
  reminderMinutes: integer('reminder_minutes').notNull().default(60),
  /** How many sessions they can book in each of their weeks without a pack. Null for no limit, 0 for none. */
  weeklyLimit: integer('weekly_limit'),
  /** The ISO weekday their weeks start on, Monday = 1. */
  weekStart: integer('week_start').notNull().default(1),
  /** The last club-local date they can book without a pack, YYYY-MM-DD. Null for no end. */
  paidThrough: text('paid_through'),
  /** Staff added them to a session, and they have no membership yet. See `visitors.ts`. */
  visitor: integer({ mode: 'boolean' }).notNull().default(false),
  /** A visitor whom staff removed. Only the row is left, so that what they came to still counts them. */
  removed: integer({ mode: 'boolean' }).notNull().default(false),
  createdAt: timestamp('created_at').notNull().default(now),
});

/** Packs the club offers, such as ten sessions to use within three months. */
export const packType = sqliteTable(
  'pack_type',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    name: text().notNull(),
    /** See `packKinds`. */
    kind: text().notNull(),
    uses: integer().notNull(),
    /** How long it's good for, from the day it's given. Null for no end. */
    days: integer(),
  },
  t => [check('pack_type_numbers', sql`${t.uses} > 0 AND (${t.days} IS NULL OR ${t.days} > 0)`)],
);

/** A pack a member has. What's left is counted from what they booked with it. See `packs.ts`. */
export const pack = sqliteTable(
  'pack',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    memberId: text('member_id')
      .notNull()
      .references(() => member.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    kind: text().notNull(),
    uses: integer().notNull(),
    /** The last club-local date it's good for, YYYY-MM-DD. Null for no end. */
    endsOn: text('ends_on'),
    createdAt: timestamp('created_at').notNull(),
  },
  t => [index('pack_member_idx').on(t.memberId), check('pack_uses', sql`${t.uses} > 0`)],
);

/** The kinds of booking that members can only make with a pack. */
export const packRule = sqliteTable('pack_rule', { kind: text().primaryKey() });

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
    /** The logo on a solid square, for phones' home screens. */
    appIcon: text('app_icon'),
    /** This close to the start, a free spot goes to whoever takes it first, not the next on the waitlist. */
    offerMinutes: integer('offer_minutes').notNull().default(60),
    /** Cancelling closer to the start than this still counts toward a member's weekly limit. */
    cancelHours: integer('cancel_hours').notNull().default(24),
    /** Whether members can look at earlier weeks of the schedule. Staff always can. */
    showPast: integer('show_past', { mode: 'boolean' }).notNull().default(false),
  },
  t => [check('club_settings_single', sql`${t.id} = 1`)],
);

/** The public home page an owner writes. A single row, missing until the first save. */
export const website = sqliteTable(
  'website',
  {
    id: integer().primaryKey(),
    draft: text({ mode: 'json' }).$type<Website>().notNull(),
    /** Goes up with each save, so two owners can't overwrite each other. */
    version: integer().notNull().default(1),
    /** What visitors see. Null while the website is off, and `/` goes to the schedule. */
    published: text({ mode: 'json' }).$type<Website>(),
    /** The finished page, made on the first visit after a change. */
    page: text(),
    /** The version of the code that made it. */
    pageBuild: text('page_build'),
    /** Goes up with each change to how the page looks, so an old page is never saved over a new one. */
    pageVersion: integer('page_version').notNull().default(1),
  },
  t => [check('website_single', sql`${t.id} = 1`)],
);

/** A weekly series. Real sessions are created from it a few weeks ahead. */
export const sessionTemplate = sqliteTable(
  'session_template',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    title: text().notNull(),
    hostId: text('host_id').references(() => member.id, { onDelete: 'set null' }),
    capacity: integer().notNull(),
    /** How many people it takes to run. The host is told when enough have booked. */
    minimum: integer(),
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
    minimum: integer(),
    /** When the host was told that enough people had booked. */
    minimumToldAt: timestamp('minimum_told_at'),
    /** Club-local date, YYYY-MM-DD. */
    localDate: text('local_date').notNull(),
    startsAt: timestamp('starts_at').notNull(),
    endsAt: timestamp('ends_at').notNull(),
    status: text({ enum: ['scheduled', 'cancelled'] })
      .notNull()
      .default('scheduled'),
    /** Why it was cancelled, in the words of whoever did it. */
    cancelReason: text('cancel_reason'),
    /** Staff said so. Otherwise, with nobody checked in, nobody kept track. See `attendance.ts`. */
    nobodyCame: integer('nobody_came', { mode: 'boolean' }).notNull().default(false),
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
    remindedAt: timestamp('reminded_at'),
    cancelledAt: timestamp('cancelled_at'),
    /** Staff took the spot away before the start, and can put them back until then. */
    takenOffAt: timestamp('taken_off_at'),
    /** When staff checked them in. */
    cameAt: timestamp('came_at'),
    /** They came without a spot, and staff gave them one at the door. */
    walkIn: integer('walk_in', { mode: 'boolean' }).notNull().default(false),
    /** Staff gave them the spot before the start. */
    added: integer({ mode: 'boolean' }).notNull().default(false),
    /** Cancelled after the cutoff, so it still counts toward the member's weekly limit or pack. */
    counts: integer({ mode: 'boolean' }).notNull().default(false),
    /** What they cancelled was a spot, not a place on the waitlist. */
    gaveUpSpot: integer('gave_up_spot', { mode: 'boolean' }).notNull().default(false),
    /** They got the spot after the cutoff without asking for it then, so they can cancel at any time. */
    freeCancel: integer('free_cancel', { mode: 'boolean' }).notNull().default(false),
    /** The pack it came from. Null when the member's week covers it, or nothing has to. */
    packId: integer('pack_id').references(() => pack.id, { onDelete: 'set null' }),
  },
  t => [
    uniqueIndex('booking_active_idx')
      .on(t.sessionId, t.memberId)
      .where(sql`status <> 'cancelled'`),
    index('booking_session_status_idx').on(t.sessionId, t.status),
    index('booking_member_idx').on(t.memberId),
    index('booking_pack_idx').on(t.packId),
  ],
);

/** A member's choice about one kind of notice. Without a row, the kind's defaults apply. */
export const noticeChoice = sqliteTable(
  'notice_choice',
  {
    memberId: text('member_id')
      .notNull()
      .references(() => member.id, { onDelete: 'cascade' }),
    /** One of `noticeKinds`, or a module's. */
    kind: text().notNull(),
    push: integer({ mode: 'boolean' }).notNull(),
    email: integer({ mode: 'boolean' }).notNull(),
  },
  t => [primaryKey({ columns: [t.memberId, t.kind] })],
);

/** A phone or browser that shows notifications. Signing out there removes it. */
export const pushDevice = sqliteTable(
  'push_device',
  {
    endpoint: text().primaryKey(),
    p256dh: text().notNull(),
    auth: text().notNull(),
    authSessionId: text('auth_session_id')
      .notNull()
      .references(() => authSession.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').notNull().default(now),
  },
  t => [index('push_device_session_idx').on(t.authSessionId)],
);

/** Proves to the push services that notifications come from this club. A single row, made when first needed. */
export const pushKeys = sqliteTable(
  'push_keys',
  {
    id: integer().primaryKey(),
    publicKey: text('public_key').notNull(),
    privateKey: text('private_key').notNull(),
  },
  t => [check('push_keys_single', sql`${t.id} = 1`)],
);

export const reportTopics = ['broken', 'supplies', 'cleaning', 'other'] as const;
export type ReportTopic = (typeof reportTopics)[number];

/** Something a member told the club: feedback on a session, or a problem at the club. */
export const report = sqliteTable(
  'report',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    memberId: text('member_id')
      .notNull()
      .references(() => member.id, { onDelete: 'cascade' }),
    /** The session it's feedback on. Without one, it's a problem. */
    sessionId: integer('session_id').references(() => session.id, { onDelete: 'cascade' }),
    topic: text({ enum: reportTopics }),
    text: text().notNull(),
    createdAt: timestamp('created_at').notNull(),
    doneAt: timestamp('done_at'),
  },
  t => [
    index('report_created_idx').on(t.createdAt),
    index('report_session_idx').on(t.sessionId),
    check('report_about', sql`(${t.sessionId} IS NULL) <> (${t.topic} IS NULL)`),
  ],
);
