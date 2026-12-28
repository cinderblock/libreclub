/**
 * Demo mode: anyone can look around as one of three people, on sample data that is replaced every night.
 *
 * Resetting deletes everything, so it only runs on a database that is empty or that a demo filled.
 */
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';
import demo from '#demo';
import modules from '#modules';
import type { Club } from './config';
import { clubToday, DAYS_AHEAD, occurrences } from './schedule';
import type { Role } from './schema';

export const demoRoles = ['member', 'staff', 'owner'] as const satisfies Role[];
export type DemoRole = (typeof demoRoles)[number];

type DemoClub = Pick<Club, 'timeZone' | 'demo'>;

const visitors: Record<DemoRole, { id: string; name: string }> = {
  member: { id: 'demo-member', name: 'Morgan Reyes' },
  staff: { id: 'demo-staff', name: 'Casey Lind' },
  owner: { id: 'demo-owner', name: 'Riley Okafor' },
};

const others = [
  'Aisha Khan',
  'Ben Carter',
  'Chloe Martin',
  'Diego Santos',
  'Elena Petrova',
  'Finn Murphy',
  'Grace Chen',
  'Hugo Weber',
  'Imani Brooks',
  'Jonas Berg',
  'Keiko Tanaka',
  'Liam Walsh',
  'Maya Patel',
  'Noah Friedman',
  'Olivia Rossi',
  'Priya Nair',
  'Quinn Taylor',
  'Rosa Delgado',
  'Sam Whitfield',
  'Tariq Aziz',
];

/** Children before parents, so foreign keys hold. */
const tables = [
  'report',
  'notice_choice',
  'push_device',
  'booking',
  'session',
  'session_template',
  'pack',
  'pack_type',
  'pack_rule',
  'member',
  'auth_session',
  'auth_account',
  'auth_passkey',
  'auth_verification',
  'auth_rate_limit',
  'auth_user',
];

/** Days before today with sessions too, so there's something to look back on. */
const PAST_DAYS = 12 * 7;

/** Grace Chen. */
const PACK_MEMBER = 'demo-6';

const problems = [
  { from: 3, topic: 'broken', text: 'The faucet in the bathroom keeps dripping.', hoursAgo: 5, fixed: false },
  { from: 8, topic: 'supplies', text: 'We’re out of paper towels by the front door.', hoursAgo: 26, fixed: false },
  { from: 14, topic: 'cleaning', text: 'The straps in the back could use a wash.', hoursAgo: 70, fixed: true },
];

/** The member's new week starts in three days, so both weeks show on the schedule. They're paid for most of it. */
function limitMember(db: D1Database, club: DemoClub, now: Date) {
  const today = Temporal.PlainDate.from(clubToday(club.timeZone, now));
  return db
    .prepare(`UPDATE member SET weekly_limit = 3, week_start = ?2, paid_through = ?3 WHERE id = ?1`)
    .bind(visitors.member.id, today.add({ days: 3 }).dayOfWeek, today.add({ days: 24 }).toString());
}

const seeded = (db: D1Database) => db.prepare(`SELECT 1 FROM auth_user WHERE id = ?`).bind(visitors.owner.id).first();

export async function resetDemo(db: D1Database, club: DemoClub, now: Date) {
  if (!club.demo) throw new Error('This club is not a demo');
  if (!(await seeded(db)) && (await db.prepare(`SELECT 1 FROM auth_user LIMIT 1`).first())) {
    throw new Error('Demo mode is on, but this database holds a real club. Refusing to reset it.');
  }

  const people = [
    ...demoRoles.map(role => ({ ...visitors[role], role, showOnLists: 1 })),
    ...others.map((name, i) => ({ id: `demo-${i}`, name, role: 'member', showOnLists: i % 4 === 0 ? 0 : 1 })),
  ].map(person => ({ ...person, email: `${person.name.toLowerCase().replace(' ', '.')}@demo.invalid` }));

  const today = clubToday(club.timeZone, now);
  const from = Temporal.PlainDate.from(today).subtract({ days: PAST_DAYS }).toString();
  const until = Temporal.PlainDate.from(today).add({ days: DAYS_AHEAD }).toString();
  const sessions = demo.series
    .flatMap((series, i) =>
      occurrences({ ...series, id: i + 1, startsOn: from, endsOn: null }, club.timeZone, from, until).map(times => ({
        ...times,
        templateId: i + 1,
      })),
    )
    .map((session, i) => ({ ...session, id: i + 1 }));

  // One batch with fixed ids, so when two first visitors both fill a new demo, neither one's links break.
  await db.batch([
    ...modules.flatMap(module => module.demo.clear(db)),
    ...tables.map(table => db.prepare(`DELETE FROM ${table}`)),
    db
      .prepare(
        `INSERT INTO auth_user (id, name, email)
         SELECT value ->> 'id', value ->> 'name', value ->> 'email' FROM json_each(?)`,
      )
      .bind(JSON.stringify(people)),
    db
      .prepare(
        `INSERT INTO member (id, role, show_on_lists)
         SELECT value ->> 'id', value ->> 'role', value ->> 'showOnLists' FROM json_each(?)`,
      )
      .bind(JSON.stringify(people)),
    db
      .prepare(
        `INSERT INTO session_template (id, title, host_id, capacity, minimum, weekdays, start_time, duration_minutes, starts_on)
         SELECT key + 1, value ->> 'title', iif(key % 3 = 2, ?4, ?2), value ->> 'capacity', value ->> 'minimum', value ->> 'weekdays', value ->> 'startTime',
           value ->> 'durationMinutes', ?3
         FROM json_each(?1)`,
      )
      .bind(JSON.stringify(demo.series), visitors.staff.id, from, visitors.owner.id),
    db
      .prepare(
        `INSERT INTO session (id, template_id, title, host_id, capacity, minimum, local_date, starts_at, ends_at)
         SELECT r.value ->> 'id', t.id, t.title, t.host_id, t.capacity, t.minimum, r.value ->> 'localDate',
           r.value ->> 'startsAt', r.value ->> 'endsAt'
         FROM json_each(?) r JOIN session_template t ON t.id = r.value ->> 'templateId'`,
      )
      .bind(JSON.stringify(sessions)),
    limitMember(db, club, now),
    // Fills each session to come with a different crowd: some half empty, some full with a waitlist.
    db
      .prepare(
        `INSERT INTO booking (session_id, member_id, status, created_at)
       SELECT sessionId, memberId, CASE WHEN place <= capacity THEN 'booked' ELSE 'waitlisted' END, ?
       FROM (
         SELECT s.id AS sessionId, m.id AS memberId, s.capacity, s.id * 7 % (s.capacity + 3) AS crowd,
           row_number() OVER (PARTITION BY s.id ORDER BY (m.rowid * 7919 + s.id * 104729) % 1009, m.id) AS place
         FROM session s JOIN member m
         WHERE s.starts_at > ?1 AND m.id NOT IN ('demo-member', 'demo-staff', 'demo-owner')
       )
       WHERE place <= crowd ORDER BY sessionId, place`,
      )
      .bind(now.getTime()),
    // Those gone by had about the same crowd every week, larger on some days than on others. Now and then, the last
    // to book cancelled a few hours before.
    db
      .prepare(
        `INSERT INTO booking (session_id, member_id, status, created_at, cancelled_at, gave_up_spot, came_at, walk_in)
         SELECT sessionId, memberId,
           CASE WHEN place > crowd THEN 'cancelled' WHEN place <= capacity THEN 'booked' ELSE 'waitlisted' END,
           -- Now and then, the last one just showed up.
           iif(walk_in, starts_at, starts_at - (24 + (sessionId * 31 + place * 17) % 96) * 3600000),
           iif(place > crowd, starts_at - (1 + sessionId % 9) * 3600000, NULL), place > crowd,
           -- Some don't come, and more of them on some days than on others.
           iif(place <= min(crowd, capacity) AND (place = 1 OR walk_in OR (sessionId + place * 5) % 17 > popular),
             starts_at, NULL),
           walk_in
         FROM (SELECT *, place > 1 AND place = crowd AND crowd <= capacity AND sessionId % 5 = 0 AS walk_in FROM (
           SELECT *, max(1, CAST(round(capacity * (0.25 + popular * 0.17)) AS INTEGER) + sessionId * 7 % 5 - 2) AS crowd
           FROM (
             SELECT s.id AS sessionId, m.id AS memberId, s.capacity, s.starts_at,
               (s.template_id * 5 + strftime('%w', s.local_date) * 3) % 6 AS popular,
               row_number() OVER (PARTITION BY s.id ORDER BY (m.rowid * 7919 + s.id * 104729) % 1009, m.id) AS place
             FROM session s JOIN member m
             WHERE s.starts_at <= ?1 AND m.id NOT IN ('demo-member', 'demo-staff', 'demo-owner')
           )
         ))
         WHERE place <= crowd OR (place = crowd + 1 AND crowd < capacity AND sessionId % 3 = 0)
         ORDER BY sessionId, place`,
      )
      .bind(now.getTime()),
    db.prepare(
      `INSERT INTO pack_type (name, kind, uses, days)
       VALUES ('Drop-in', 'session', 1, 30), ('10-pack', 'session', 10, 90), ('20-pack', 'session', 20, 180)`,
    ),
    // One person has no membership, only a pack. Their latest bookings came from it.
    db.prepare(`UPDATE member SET weekly_limit = 0 WHERE id = ?`).bind(PACK_MEMBER),
    db
      .prepare(
        `INSERT INTO pack (member_id, name, kind, uses, ends_on, created_at)
         SELECT ?1, name, kind, uses, ?2, ?3 FROM pack_type WHERE name = '10-pack'`,
      )
      .bind(PACK_MEMBER, Temporal.PlainDate.from(today).add({ days: 60 }).toString(), now.getTime()),
    db
      .prepare(
        `UPDATE booking SET pack_id = (SELECT id FROM pack WHERE member_id = ?1) WHERE id IN (
           SELECT b.id FROM booking b JOIN session s ON s.id = b.session_id
           WHERE b.member_id = ?1 AND b.status = 'booked' ORDER BY s.starts_at DESC LIMIT 7)`,
      )
      .bind(PACK_MEMBER),
    // The member went to one that had room, and hasn't said yet how it was.
    db
      .prepare(
        `INSERT INTO booking (session_id, member_id, status, created_at)
         SELECT s.id, ?2, 'booked', ?1 FROM session s
         WHERE s.ends_at < ?1 AND (SELECT count(*) FROM booking WHERE session_id = s.id) < s.capacity
         ORDER BY s.starts_at DESC LIMIT 1`,
      )
      .bind(now.getTime(), visitors.member.id),
    db
      .prepare(
        `INSERT INTO report (member_id, topic, text, created_at, done_at)
         SELECT 'demo-' || (value ->> 'from'), value ->> 'topic', value ->> 'text',
           ?2 - (value ->> 'hoursAgo') * 3600000, iif(value ->> 'fixed', ?2 - 3600000, NULL)
         FROM json_each(?1) ORDER BY key DESC`,
      )
      .bind(JSON.stringify(problems), now.getTime()),
    db
      .prepare(
        `INSERT INTO report (member_id, session_id, text, created_at)
         SELECT b.member_id, b.session_id, 'Great pace today. Could we start a few minutes earlier next time?', ?1
         FROM booking b JOIN session s ON s.id = b.session_id
         WHERE s.ends_at < ?1 AND b.status = 'booked' AND b.member_id <> ?2 ORDER BY s.starts_at DESC, b.id LIMIT 1`,
      )
      .bind(now.getTime(), visitors.member.id),
    ...modules.flatMap(module =>
      module.demo.fill(db, { today, now, timeZone: club.timeZone, visitor: visitors.member.id }),
    ),
  ]);
}

/** Fills a brand new demo, so its first visitor doesn't find it empty. */
export async function seedDemo(db: D1Database, club: DemoClub) {
  if (!(await seeded(db))) await resetDemo(db, club, new Date());
}

/** Readies a visitor's account, undoing whatever an earlier visitor changed about it. */
async function prepareVisitor(db: D1Database, club: DemoClub, role: DemoRole) {
  await seedDemo(db, club);
  const { id, name } = visitors[role];
  await db.batch([
    db.prepare(`UPDATE auth_user SET name = ?2 WHERE id = ?1`).bind(id, name),
    db.prepare(`UPDATE member SET role = ?2 WHERE id = ?1`).bind(id, role),
    limitMember(db, club, new Date()),
  ]);
  return id;
}

/** Signs a visitor in without a password. Exists for every club, but only answers in demo mode, and never over HTTP. */
export function demoSignIn(db: D1Database, club: DemoClub) {
  return {
    id: 'libreclub-demo',
    endpoints: {
      signInDemo: createAuthEndpoint(
        '/demo/sign-in',
        { method: 'POST', body: z.object({ role: z.enum(demoRoles) }), metadata: { SERVER_ONLY: true } },
        async ctx => {
          if (!club.demo) throw new APIError('NOT_FOUND');
          const id = await prepareVisitor(db, club, ctx.body.role);
          const user = await ctx.context.internalAdapter.findUserById(id);
          const session = await ctx.context.internalAdapter.createSession(id);
          if (!user || !session) throw new APIError('INTERNAL_SERVER_ERROR');
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ ok: true });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}

/** The parts of better-auth a demo needs. Emailed links and passkeys would let visitors lock each other out. */
export const demoAuthPaths = ['/api/auth/get-session', '/api/auth/sign-out'];
