/**
 * Demo mode: anyone can look around as one of three people, on sample data that is replaced every night.
 *
 * Resetting deletes everything, so it only runs on a database that is empty or that a demo filled.
 */
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';
import type { Club, ClubSettings } from './config';
import { clubToday, extendSchedule } from './schedule';
import type { Role } from './schema';

export const demoRoles = ['member', 'staff', 'owner'] as const satisfies Role[];
export type DemoRole = (typeof demoRoles)[number];

/** Fixed, because everyone would see a visitor's change, even on the sign-in page. */
export const demoClub: ClubSettings = {
  name: 'LibreClub Demo',
  color: '#087f5b',
  words: { session: { one: 'class', many: 'classes' }, host: { one: 'coach', many: 'coaches' } },
};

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

const series = [
  { title: 'Early Bird', weekdays: [1, 2, 3, 4, 5], startTime: '06:00', durationMinutes: 60, capacity: 10 },
  { title: 'Lunch Hour', weekdays: [1, 3, 5], startTime: '12:00', durationMinutes: 45, capacity: 8 },
  { title: 'After Work', weekdays: [1, 2, 3, 4], startTime: '17:30', durationMinutes: 60, capacity: 12 },
  { title: 'Beginners Welcome', weekdays: [2, 4], startTime: '18:45', durationMinutes: 60, capacity: 6 },
  { title: 'Weekend Open', weekdays: [6, 7], startTime: '09:00', durationMinutes: 90, capacity: 14 },
];

/** Children before parents, so foreign keys hold. */
const tables = [
  'booking',
  'session',
  'session_template',
  'member',
  'auth_session',
  'auth_account',
  'auth_passkey',
  'auth_verification',
  'auth_rate_limit',
  'auth_user',
];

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

  await db.batch([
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
        `INSERT INTO session_template (title, host_id, capacity, weekdays, start_time, duration_minutes, starts_on)
         SELECT value ->> 'title', ?2, value ->> 'capacity', value ->> 'weekdays', value ->> 'startTime',
           value ->> 'durationMinutes', ?3
         FROM json_each(?1)`,
      )
      .bind(JSON.stringify(series), visitors.staff.id, clubToday(club.timeZone, now)),
  ]);
  await extendSchedule(db, club.timeZone, now);

  // Fills each session with a different crowd: some half empty, some full with a waitlist.
  await db
    .prepare(
      `INSERT INTO booking (session_id, member_id, status, created_at)
       SELECT sessionId, memberId, CASE WHEN place <= capacity THEN 'booked' ELSE 'waitlisted' END, ?
       FROM (
         SELECT s.id AS sessionId, m.id AS memberId, s.capacity, s.id * 7 % (s.capacity + 3) AS crowd,
           row_number() OVER (PARTITION BY s.id ORDER BY (m.rowid * 7919 + s.id * 104729) % 1009, m.id) AS place
         FROM session s JOIN member m WHERE m.id NOT IN ('demo-member', 'demo-staff', 'demo-owner')
       )
       WHERE place <= crowd ORDER BY sessionId, place`,
    )
    .bind(now.getTime())
    .run();
}

/** Readies a visitor's account, undoing whatever an earlier visitor changed about it. */
async function prepareVisitor(db: D1Database, club: DemoClub, role: DemoRole) {
  if (!(await seeded(db))) await resetDemo(db, club, new Date());
  const { id, name } = visitors[role];
  await db.batch([
    db.prepare(`UPDATE auth_user SET name = ?2 WHERE id = ?1`).bind(id, name),
    db.prepare(`UPDATE member SET role = ?2 WHERE id = ?1`).bind(id, role),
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
