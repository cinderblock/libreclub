/**
 * Booking time with a host. Like the base's booking, every write decides in the same statement, so two people can't
 * take the same time.
 */
import type { Club } from '../../base/server/config';
import type { Viewer } from '../../base/server/viewer';
import { cancelTerms, pastCutoff, pastGrace } from '../../base/server/allowance';
import type { Lock } from '../../base/server/module';
import { needsPack, packFor, type PackKind } from '../../base/server/packs';
import { clubToday, DAYS_AHEAD } from '../../base/server/schedule';

/** One booking takes one from a pack, however many people come. */
export const trainingPacks: PackKind = {
  kind: 'training',
  words: () => ({ one: 'training session', many: 'training sessions' }),
  // A request holds its place until the host answers, or it's too late to.
  used: (pack, now) =>
    `(SELECT count(*) FROM training_booking paid WHERE paid.pack_id = ${pack}.id
        AND (paid.status = 'booked' OR paid.counts = 1 OR (paid.status = 'asked' AND paid.starts_at > ${now})))`,
};

export interface Coach {
  id: string;
  name: string;
  offers: boolean;
  minutes: number;
  mostPeople: number;
  asksFirst: boolean;
  noticeHours: number;
  note: string;
}

export interface Hours {
  id: number;
  weekday: number;
  /** Minutes past midnight on the club's clock. */
  starts: number;
  ends: number;
}

export interface Opening {
  /** Minutes past midnight on the club's clock. */
  minutes: number;
  startsAt: number;
}

type Row = Omit<Coach, 'offers' | 'asksFirst'> & { offers: number; asksFirst: number };
const toCoach = (row: Row): Coach => ({ ...row, offers: Boolean(row.offers), asksFirst: Boolean(row.asksFirst) });

const columns = `m.id, u.name, coalesce(c.offers, 0) AS offers, coalesce(c.minutes, 60) AS minutes,
  coalesce(c.most_people, 1) AS mostPeople, coalesce(c.asks_first, 1) AS asksFirst,
  coalesce(c.notice_hours, 24) AS noticeHours, coalesce(c.note, '') AS note`;

/** Someone on the staff, with how they give training, or how they would if they've never said. */
export async function coachSettings(db: D1Database, id: string): Promise<Coach> {
  const row = await db
    .prepare(
      `SELECT ${columns} FROM member m JOIN auth_user u ON u.id = m.id LEFT JOIN training_coach c ON c.member_id = m.id
       WHERE m.id = ?`,
    )
    .bind(id)
    .first<Row>();
  return toCoach(row!);
}

/** Everyone whose training can be booked, except by themselves. */
export async function coachesFor(db: D1Database, viewer: string): Promise<Coach[]> {
  const { results } = await db
    .prepare(
      `SELECT ${columns} FROM training_coach c JOIN member m ON m.id = c.member_id JOIN auth_user u ON u.id = m.id
       WHERE c.offers AND m.role <> 'member' AND m.id <> ?
         AND EXISTS (SELECT 1 FROM training_hours WHERE coach_id = m.id)
       ORDER BY u.name`,
    )
    .bind(viewer)
    .all<Row>();
  return results.map(toCoach);
}

export async function hoursOf(db: D1Database, coach: string): Promise<Hours[]> {
  const { results } = await db
    .prepare(`SELECT id, weekday, starts, ends FROM training_hours WHERE coach_id = ? ORDER BY weekday, starts`)
    .bind(coach)
    .all<Hours>();
  return results;
}

export async function daysOff(db: D1Database, coach: string, from: string): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT local_date AS date FROM training_day_off WHERE coach_id = ? AND local_date >= ? ORDER BY local_date`,
    )
    .bind(coach, from)
    .all<{ date: string }>();
  return results.map(({ date }) => date);
}

const startOf = (date: string, minutes: number, timeZone: string) =>
  Temporal.PlainDate.from(date).toZonedDateTime({
    timeZone,
    plainTime: Temporal.PlainTime.from({ hour: Math.floor(minutes / 60), minute: minutes % 60 }),
  }).epochMilliseconds;

/** As far as the schedule is filled in, because a time can't clash with a session that doesn't exist yet. */
const lastDay = (timeZone: string, now: Date) =>
  Temporal.PlainDate.from(clubToday(timeZone, now)).add({ days: DAYS_AHEAD - 1 });

/** The times someone could book now, for each day that has any. */
export async function openings(db: D1Database, coach: Coach, viewer: string, timeZone: string, now: Date) {
  const today = clubToday(timeZone, now);
  const [hours, off, busy] = await Promise.all([
    hoursOf(db, coach.id),
    daysOff(db, coach.id, today),
    db
      .prepare(
        `SELECT starts_at AS starts, ends_at AS ends FROM session
         WHERE host_id = ?1 AND status = 'scheduled' AND ends_at > ?3
         UNION ALL SELECT starts_at, ends_at FROM training_booking
         WHERE (coach_id = ?1 OR member_id IN (?1, ?2) OR coach_id = ?2) AND status IN ('asked', 'booked')
           AND ends_at > ?3`,
      )
      .bind(coach.id, viewer, now.getTime())
      .all<{ starts: number; ends: number }>(),
  ]);
  const earliest = now.getTime() + coach.noticeHours * 3_600_000;
  const last = lastDay(timeZone, now);
  const days: { date: string; times: Opening[] }[] = [];
  for (
    let day = Temporal.PlainDate.from(today);
    Temporal.PlainDate.compare(day, last) <= 0;
    day = day.add({ days: 1 })
  ) {
    const date = day.toString();
    if (off.includes(date)) continue;
    const times = hours
      .filter(({ weekday }) => weekday === day.dayOfWeek)
      .flatMap(({ starts, ends }) =>
        Array.from({ length: Math.floor((ends - starts) / coach.minutes) }, (_, i) => starts + i * coach.minutes),
      )
      .map(minutes => ({ minutes, startsAt: startOf(date, minutes, timeZone) }))
      .filter(
        ({ startsAt }) =>
          startsAt >= earliest &&
          !busy.results.some(({ starts, ends }) => starts < startsAt + coach.minutes * 60_000 && ends > startsAt),
      );
    if (times.length > 0) days.push({ date, times });
  }
  return days;
}

export interface Request {
  coach: string;
  member: string;
  date: string;
  minutes: number;
  people: number;
  note: string;
}

/**
 * Takes a time, or asks for it if the host confirms each one. Null if it can't be had, such as when it's taken.
 * It comes from the member's pack if they have one, and at some clubs they need one.
 */
export async function ask(db: D1Database, request: Request, timeZone: string, now: Date) {
  const { coach, member, date, minutes, people, note } = request;
  // Not outside, because the base's packs load this module first.
  const pack = packFor(trainingPacks, '?2', '?3', '?7');
  return db
    .prepare(
      `INSERT INTO training_booking
         (coach_id, member_id, local_date, starts_at, ends_at, people, note, status, created_at, pack_id)
       SELECT c.member_id, ?2, ?3, ?4, ?4 + c.minutes * 60000, ?5, ?6, iif(c.asks_first, 'asked', 'booked'), ?7, ${pack}
       FROM training_coach c JOIN member m ON m.id = c.member_id
       WHERE c.member_id = ?1 AND c.member_id <> ?2 AND c.offers AND m.role <> 'member'
         AND ?5 BETWEEN 1 AND c.most_people AND ?4 >= ?7 + c.notice_hours * 3600000 AND ?3 <= ?8
         AND (NOT ${needsPack(trainingPacks.kind)} OR ${pack} IS NOT NULL)
         AND EXISTS (
           SELECT 1 FROM training_hours h
           WHERE h.coach_id = c.member_id AND h.weekday = ?9 AND h.starts <= ?10 AND h.ends >= ?10 + c.minutes
             AND (?10 - h.starts) % c.minutes = 0)
         AND NOT EXISTS (SELECT 1 FROM training_day_off WHERE coach_id = c.member_id AND local_date = ?3)
         AND NOT EXISTS (
           SELECT 1 FROM session s
           WHERE s.host_id = c.member_id AND s.status = 'scheduled'
             AND s.starts_at < ?4 + c.minutes * 60000 AND s.ends_at > ?4)
         AND NOT EXISTS (
           SELECT 1 FROM training_booking b
           WHERE (b.coach_id IN (c.member_id, ?2) OR b.member_id IN (c.member_id, ?2))
             AND b.status IN ('asked', 'booked') AND b.starts_at < ?4 + c.minutes * 60000 AND b.ends_at > ?4)
       RETURNING id, status`,
    )
    .bind(
      coach,
      member,
      date,
      startOf(date, minutes, timeZone),
      people,
      note,
      now.getTime(),
      lastDay(timeZone, now).toString(),
      Temporal.PlainDate.from(date).dayOfWeek,
      minutes,
    )
    .first<{ id: number; status: 'asked' | 'booked' }>();
}

export interface Changed {
  coachId: string;
  memberId: string;
}

/** The host says yes or no to a request that's still open. */
export function answer(db: D1Database, id: number, coach: string, yes: boolean, now: Date) {
  return db
    .prepare(
      `UPDATE training_booking SET status = ?3, changed_at = ?4
       WHERE id = ?1 AND coach_id = ?2 AND status = 'asked' AND starts_at > ?4
       RETURNING coach_id AS coachId, member_id AS memberId`,
    )
    .bind(id, coach, yes ? 'booked' : 'declined', now.getTime())
    .first<Changed>();
}

/** When it was booked, or the host said yes. `booking` is SQL. */
const bookedAt = (booking: string) => `coalesce(${booking}.changed_at, ${booking}.created_at)`;

/** Whether it's too late for the member to get it back in their pack. Both are SQL. */
const tooLate = (booking: string, now: string) =>
  `(${pastCutoff(booking, now)} AND ${pastGrace(bookedAt(booking), now)})`;

/**
 * Either side can, until it starts. A member who does it after the club's cutoff doesn't get it back in their pack,
 * unless it was only just booked.
 */
export function cancel(db: D1Database, id: number, person: string, now: Date) {
  return db
    .prepare(
      `UPDATE training_booking SET status = 'cancelled', changed_at = ?3,
         counts = status = 'booked' AND pack_id IS NOT NULL AND ?2 = member_id
           AND ${tooLate('training_booking', '?3')}
       WHERE id = ?1 AND ?2 IN (coach_id, member_id) AND status IN ('asked', 'booked') AND starts_at > ?3
       RETURNING coach_id AS coachId, member_id AS memberId`,
    )
    .bind(id, person, now.getTime())
    .first<Changed>();
}

export interface Booked {
  id: number;
  coachId: string;
  coach: string;
  memberId: string;
  member: string;
  localDate: string;
  startsAt: number;
  endsAt: number;
  people: number;
  note: string;
  status: 'asked' | 'booked';
  /** The name of the pack it came from. */
  pack: string | null;
  /** Whether it's too late for the member to cancel and get it back in their pack. */
  late: number;
  /** When it was booked, or the host said yes. */
  takenAt: number;
}

/**
 * What someone gives or gets between two club-local dates, or everyone if `person` is null. A request nobody answered
 * in time is left out.
 */
export async function trainingOf(db: D1Database, person: string | null, from: string, until: string, now: Date) {
  const { results } = await db
    .prepare(
      `SELECT b.id, b.coach_id AS coachId, c.name AS coach, b.member_id AS memberId, m.name AS member,
         b.local_date AS localDate, b.starts_at AS startsAt, b.ends_at AS endsAt, b.people, b.note, b.status,
         p.name AS pack, p.id IS NOT NULL AND b.status = 'booked' AND ${tooLate('b', '?4')} AS late,
         ${bookedAt('b')} AS takenAt
       FROM training_booking b JOIN auth_user c ON c.id = b.coach_id JOIN auth_user m ON m.id = b.member_id
         LEFT JOIN pack p ON p.id = b.pack_id
       WHERE (?1 IS NULL OR ?1 IN (b.coach_id, b.member_id)) AND b.local_date >= ?2 AND b.local_date < ?3
         AND (b.status = 'booked' OR (b.status = 'asked' AND b.starts_at > ?4))
       ORDER BY b.starts_at`,
    )
    .bind(person, from, until, now.getTime())
    .all<Booked>();
  return results;
}

/** Everything still to come, of the kind above. */
export async function upcomingOf(db: D1Database, person: string | null, timeZone: string, now: Date) {
  const all = await trainingOf(db, person, clubToday(timeZone, now), '9999-12-31', now);
  return all.filter(({ endsAt }) => endsAt > now.getTime());
}

export type Settings = Omit<Coach, 'id' | 'name'>;

export async function saveSettings(db: D1Database, coach: string, settings: Settings) {
  const { offers, minutes, mostPeople, asksFirst, noticeHours, note } = settings;
  await db
    .prepare(
      `INSERT INTO training_coach (member_id, offers, minutes, most_people, asks_first, notice_hours, note)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (member_id) DO UPDATE SET offers = ?2, minutes = ?3, most_people = ?4, asks_first = ?5,
         notice_hours = ?6, note = ?7`,
    )
    .bind(coach, offers ? 1 : 0, minutes, mostPeople, asksFirst ? 1 : 0, noticeHours, note)
    .run();
}

const known = (db: D1Database, coach: string) =>
  db.prepare(`INSERT INTO training_coach (member_id) VALUES (?) ON CONFLICT DO NOTHING`).bind(coach);

/** Adds the same hours to several weekdays. Answers how many of them had room, because hours can't overlap. */
export async function addHours(db: D1Database, coach: string, weekdays: number[], starts: number, ends: number) {
  const [, added] = await db.batch([
    known(db, coach),
    db
      .prepare(
        `INSERT INTO training_hours (coach_id, weekday, starts, ends)
         SELECT ?1, d.value, ?3, ?4 FROM json_each(?2) d
         WHERE NOT EXISTS (
           SELECT 1 FROM training_hours h
           WHERE h.coach_id = ?1 AND h.weekday = d.value AND h.starts < ?4 AND h.ends > ?3)`,
      )
      .bind(coach, JSON.stringify(weekdays), starts, ends),
  ]);
  return added!.meta.changes;
}

export const removeHours = (db: D1Database, coach: string, id: number) =>
  db.prepare(`DELETE FROM training_hours WHERE id = ? AND coach_id = ?`).bind(id, coach).run();

export const addDayOff = (db: D1Database, coach: string, date: string) =>
  db.batch([
    known(db, coach),
    db
      .prepare(`INSERT INTO training_day_off (coach_id, local_date) VALUES (?, ?) ON CONFLICT DO NOTHING`)
      .bind(coach, date),
  ]);

export const removeDayOff = (db: D1Database, coach: string, date: string) =>
  db.prepare(`DELETE FROM training_day_off WHERE coach_id = ? AND local_date = ?`).bind(coach, date).run();

/** SQL: whether a member has training, or has asked for some, that isn't over. */
export const comingUp = (member: string, now: string) =>
  `EXISTS (SELECT 1 FROM training_booking t
     WHERE t.member_id = ${member} AND t.status IN ('asked', 'booked') AND t.ends_at > ${now})`;

/** For the member: until when they can cancel and get it back in their pack. Null if none paid for it. */
export function lockOf(viewer: Viewer, club: Club, row: Booked, now: Date): Lock | null {
  // A request can be taken back any time before it's confirmed.
  if (row.status !== 'booked' || row.pack === null || row.memberId !== viewer.id) return null;
  // Nobody can cancel after that.
  if (row.startsAt <= now.getTime()) return null;
  const terms = { ...row, mine: 'booked', counted: 0, freeCancel: null, fromPack: true };
  const { cancelBy, msLeft, late } = cancelTerms(viewer, club, terms, now.getTime());
  return msLeft === null ? null : { cancelBy, msLeft, late };
}
