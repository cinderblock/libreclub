/**
 * Weekly limits: how many sessions a member can book in each of their weeks, which can start on any day.
 *
 * What's left is never stored. It's counted from the bookings each time, so it can't drift from them, and
 * changing someone's limit or start day needs no repair. A booking counts from when it's made until it's
 * cancelled, or for good if it's cancelled after the club's cutoff and more than a few minutes after it was made.
 * Waiting for a spot doesn't count, and neither does what comes from a pack.
 */
import { newClub, type Club } from './config';
import { GRACE_MINUTES } from './grace';
import { isUsable, packFor, sessionPacks, type Pack } from './packs';

export interface Allowance {
  id: string;
  /** Null for no limit, 0 for packs only. */
  weeklyLimit: number | null;
  /** ISO weekday, Monday = 1. */
  weekStart: number;
}

/** The first day of the week that `date` is in. Both are SQL. */
const firstDay = (date: string, weekStart: string) =>
  `date(${date}, '-' || ((strftime('%w', ${date}) + 7 - ${weekStart} % 7) % 7) || ' days')`;

/** Whether a member's own week covers this session, without a pack. `member` and `session` are SQL. */
const fitsWeek = (member: string, session: string) => {
  const first = firstDay(`${session}.local_date`, 'owner.week_start');
  return `EXISTS (
    SELECT 1 FROM member owner WHERE owner.id = ${member}
      AND (owner.paid_through IS NULL OR ${session}.local_date <= owner.paid_through)
      AND (owner.weekly_limit IS NULL OR owner.weekly_limit > (
      SELECT count(DISTINCT held.session_id) FROM booking held JOIN session taken ON taken.id = held.session_id
      WHERE held.member_id = owner.id AND held.session_id <> ${session}.id AND taken.status = 'scheduled'
        AND held.pack_id IS NULL AND (held.status = 'booked' OR held.counts = 1)
        AND taken.local_date >= ${first} AND taken.local_date < date(${first}, '+7 days'))))`;
};

/** An earlier booking of the same session that still counts toward a pack, because they cancelled it too late. */
const counted = (member: string, session: string) =>
  `FROM booking again WHERE again.session_id = ${session}.id AND again.member_id = ${member} AND again.counts = 1
    AND again.pack_id IS NOT NULL`;

const sessionPack = (member: string, session: string) =>
  // How many sessions it has paid for doesn't depend on the time.
  packFor(sessionPacks, member, `${session}.local_date`, '0');

/**
 * Whether a member can have this session: it's no later than the day they're paid through and fits with the others
 * they have that week, or they have a pack for it. `member` and `session` are SQL.
 */
export const hasRoom = (member: string, session: string) =>
  `(EXISTS (SELECT 1 ${counted(member, session)}) OR ${fitsWeek(member, session)}
    OR ${sessionPack(member, session)} IS NOT NULL)`;

/**
 * The pack a session comes from, or null when the member's week covers it, which goes first. Coming back to one that
 * a pack already paid for takes nothing more.
 */
export const paidWith = (member: string, session: string) =>
  `CASE WHEN EXISTS (SELECT 1 ${counted(member, session)}) THEN (SELECT again.pack_id ${counted(member, session)} LIMIT 1)
     WHEN ${fitsWeek(member, session)} THEN NULL ELSE ${sessionPack(member, session)} END`;

/** Why neither a member's week nor a pack covers a session. */
export type Barred = 'unpaid' | 'week-used' | 'no-pack';

/** For a member who doesn't have room. `owner` is their row. */
export const whyBarred = (owner: string, session: string) =>
  `CASE WHEN ${owner}.weekly_limit = 0 THEN 'no-pack' WHEN ${session}.local_date > ${owner}.paid_through THEN 'unpaid'
     ELSE 'week-used' END`;

/** Whether the time to cancel and get the session back has passed. `session` and `now` are SQL. */
export const pastCutoff = (session: string, now: string) =>
  `(${session}.starts_at - coalesce((SELECT cancel_hours FROM club_settings), ${newClub.cancelHours}) * 3600000 <= ${now})`;

const GRACE = GRACE_MINUTES * 60_000;

/** Whether the time to take back a booking made at `taken` has passed. Both are SQL. */
export const pastGrace = (taken: string, now: string) => `(${taken} + ${GRACE} <= ${now})`;

/** When someone got their spot, which can be later than when they joined the waitlist. `booking` is SQL. */
export const takenAt = (booking: string) => `coalesce(${booking}.promoted_at, ${booking}.created_at)`;

/** The same as `pastCutoff`, outside of SQL. */
export const pastCutoffAt = (startsAt: number, { cancelHours }: Pick<Club, 'cancelHours'>, now: number) =>
  startsAt - cancelHours * 3_600_000 <= now;

export interface Week {
  /** Club-local dates, YYYY-MM-DD. The last day is part of the week. */
  first: string;
  last: string;
  /** The same days, for reading. */
  firstDay: string;
  lastDay: string;
  limit: number;
  used: number;
}

const readable = (date: string) =>
  new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(date),
  );

export function weekOf(date: string, weekStart: number): { first: string; last: string } {
  const day = Temporal.PlainDate.from(date);
  const first = day.subtract({ days: (day.dayOfWeek - weekStart + 7) % 7 });
  return { first: first.toString(), last: first.add({ days: 6 }).toString() };
}

/** A member's weeks that touch these dates, in order. Empty without a limit, or with only packs. */
export async function weeksBetween(
  db: D1Database,
  { id, weeklyLimit, weekStart }: Allowance,
  from: string,
  to: string,
): Promise<Week[]> {
  if (!weeklyLimit) return [];
  const weeks: Week[] = [];
  for (let date = from; date <= to;) {
    const week = weekOf(date, weekStart);
    weeks.push({
      ...week,
      firstDay: readable(week.first),
      lastDay: readable(week.last),
      limit: weeklyLimit,
      used: 0,
    });
    date = Temporal.PlainDate.from(week.last).add({ days: 1 }).toString();
  }
  const { results } = await db
    .prepare(
      `SELECT s.local_date AS date, count(DISTINCT s.id) AS used FROM booking b JOIN session s ON s.id = b.session_id
       WHERE b.member_id = ?1 AND s.status = 'scheduled' AND (b.status = 'booked' OR b.counts = 1)
         AND b.pack_id IS NULL AND s.local_date >= ?2 AND s.local_date <= ?3
       GROUP BY s.local_date`,
    )
    .bind(id, weeks[0]!.first, weeks.at(-1)!.last)
    .all<{ date: string; used: number }>();
  for (const { date, used } of results) weeks.find(week => date <= week.last)!.used += used;
  return weeks;
}

/** What packs have to do with a session, for someone who looks at it. */
export interface PackTerms {
  /** Whether it comes from a pack, or would. A week that's used up isn't known here. */
  fromPack: boolean;
  /** Whether booking it now would take one from a pack, with the same exception. */
  usesPack: boolean;
  /** Whether they have a pack that could cover it. */
  hasPack: boolean;
  /** Why they can't book it, besides a week that's used up. */
  barred: Exclude<Barred, 'week-used'> | null;
}

export function packTerms(
  { weeklyLimit, paidThrough }: { weeklyLimit: number | null; paidThrough: string | null },
  packs: Pick<Pack, 'left' | 'endsOn'>[],
  {
    localDate,
    mine,
    counted,
    packId,
  }: { localDate: string; mine: string | null; counted: number; packId: number | null },
): PackTerms {
  const hasPack = packs.some(pack => isUsable(pack, localDate));
  const unpaid = paidThrough !== null && localDate > paidThrough;
  const outside = weeklyLimit === 0 || unpaid;
  const usesPack = outside && hasPack && mine !== 'booked' && packId === null;
  return {
    fromPack: packId !== null || usesPack,
    usesPack,
    hasPack,
    barred: !outside || hasPack || (counted && packId !== null) ? null : weeklyLimit === 0 ? 'no-pack' : 'unpaid',
  };
}

/** What a session means for the viewer's week. */
export interface CancelTerms {
  /** Whether it's past the cutoff, so a spot taken now can only be given back for a few minutes. */
  brief: boolean;
  /** The first day of the week it counts toward. Null without a limit, or if it's from a pack. */
  week: string | null;
  /** The last moment to cancel and get it back, for reading. Null when that's any time before it starts. */
  cancelBy: string | null;
  /** How long that was away when the page was made, so that a wrong clock on the viewer's device doesn't matter. */
  msLeft: number | null;
  /** Whether giving up the spot they have would still count. */
  late: boolean;
}

export function cancelTerms(
  { weeklyLimit, weekStart }: Allowance,
  { cancelHours, timeZone }: Pick<Club, 'cancelHours' | 'timeZone'>,
  row: {
    localDate: string;
    startsAt: number;
    mine: string | null;
    /** When they got their spot. */
    takenAt: number | null;
    /** Whether it counts already, because they gave up a spot in it too late before. */
    counted: number;
    freeCancel: number | null;
    /** Whether it comes from a pack, or would. */
    fromPack: boolean;
  },
  now: number,
): CancelTerms {
  const { localDate, startsAt, mine, takenAt, counted, freeCancel, fromPack } = row;
  const free = { cancelBy: null, msLeft: null, late: false, brief: false };
  if (weeklyLimit === null && !fromPack) return { week: null, ...free };
  const week = weeklyLimit && !fromPack ? weekOf(localDate, weekStart).first : null;
  if (freeCancel || cancelHours === 0) return { week, ...free };
  const cutoff = startsAt - cancelHours * 3_600_000;
  const brief = cutoff <= now;
  const booked = mine === 'booked';
  if (brief && !booked) return { week, cancelBy: null, msLeft: null, late: false, brief };
  const until = booked ? Math.min(startsAt, Math.max(cutoff, (takenAt ?? 0) + GRACE)) : cutoff;
  const cancelBy = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(until);
  return { week, cancelBy, msLeft: until - now, late: brief && (Boolean(counted) || until <= now), brief };
}
