/**
 * Weekly limits: how many sessions a member can book in each of their weeks, which can start on any day.
 *
 * What's left is never stored. It's counted from the bookings each time, so it can't drift from them, and
 * changing someone's limit or start day needs no repair. A booking counts from when it's made until it's
 * cancelled, or for good if it's cancelled after the club's cutoff. Waiting for a spot doesn't count.
 */
import { newClub, type Club } from './config';

export interface Allowance {
  id: string;
  /** Null for no limit. */
  weeklyLimit: number | null;
  /** ISO weekday, Monday = 1. */
  weekStart: number;
}

/** The first day of the week that `date` is in. Both are SQL. */
const firstDay = (date: string, weekStart: string) =>
  `date(${date}, '-' || ((strftime('%w', ${date}) + 7 - ${weekStart} % 7) % 7) || ' days')`;

/**
 * Whether a member can have this session: it's no later than the day they're paid through, and fits with the others
 * they have that week. `member` and `session` are SQL.
 */
export const hasRoom = (member: string, session: string) => {
  const first = firstDay(`${session}.local_date`, 'owner.week_start');
  return `EXISTS (
    SELECT 1 FROM member owner WHERE owner.id = ${member}
      AND (owner.paid_through IS NULL OR ${session}.local_date <= owner.paid_through)
      AND (owner.weekly_limit IS NULL OR owner.weekly_limit > (
      SELECT count(DISTINCT held.session_id) FROM booking held JOIN session taken ON taken.id = held.session_id
      WHERE held.member_id = owner.id AND held.session_id <> ${session}.id AND taken.status = 'scheduled'
        AND (held.status = 'booked' OR held.counts = 1)
        AND taken.local_date >= ${first} AND taken.local_date < date(${first}, '+7 days'))))`;
};

/** Whether the time to cancel and get the session back has passed. `session` and `now` are SQL. */
export const pastCutoff = (session: string, now: string) =>
  `(${session}.starts_at - coalesce((SELECT cancel_hours FROM club_settings), ${newClub.cancelHours}) * 3600000 <= ${now})`;

/** Without the weekday, such as "January 5". */
export const longDate = (date: string) =>
  new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    // Only when it could be mistaken for another year's.
    ...(Math.abs(Date.parse(date) - Date.now()) > 180 * 86_400_000 && { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(new Date(date));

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

/** A member's weeks that touch these dates, in order. Empty for someone without a limit. */
export async function weeksBetween(
  db: D1Database,
  { id, weeklyLimit, weekStart }: Allowance,
  from: string,
  to: string,
): Promise<Week[]> {
  if (weeklyLimit === null) return [];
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
         AND s.local_date >= ?2 AND s.local_date <= ?3
       GROUP BY s.local_date`,
    )
    .bind(id, weeks[0]!.first, weeks.at(-1)!.last)
    .all<{ date: string; used: number }>();
  for (const { date, used } of results) weeks.find(week => date <= week.last)!.used += used;
  return weeks;
}

/** What a session means for the viewer's week. */
export interface CancelTerms {
  /** The first day of the week it counts toward. Null without a limit. */
  week: string | null;
  /** The last moment to cancel and get it back, for reading. Null when that's any time before it starts. */
  cancelBy: string | null;
  /** Whether cancelling now would still count. */
  late: boolean;
}

export function cancelTerms(
  { weeklyLimit, weekStart }: Allowance,
  { cancelHours, timeZone }: Pick<Club, 'cancelHours' | 'timeZone'>,
  { localDate, startsAt, freeCancel }: { localDate: string; startsAt: number; freeCancel: number | null },
  now: number,
): CancelTerms {
  if (weeklyLimit === null) return { week: null, cancelBy: null, late: false };
  const { first: week } = weekOf(localDate, weekStart);
  if (freeCancel || cancelHours === 0) return { week, cancelBy: null, late: false };
  const cutoff = startsAt - cancelHours * 3_600_000;
  const cancelBy = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(cutoff);
  return { week, cancelBy, late: cutoff <= now };
}
