/**
 * What an owner needs to decide which sessions to add, move, or drop, and who runs them. All of it comes from
 * bookings, except for no-shows, which need staff to check people in.
 */
import { pastGrace, takenAt } from './allowance';
import { keptTrack } from './attendance';
import { newClub } from './config';
import { fill } from './fill';
import { clubToday } from './schedule';
import { minutesOf } from './time';

/** One session that has been held, or was cancelled. */
export interface Held {
  title: string;
  hostId: string | null;
  host: string | null;
  capacity: number;
  minimum: number | null;
  localDate: string;
  startsAt: number;
  endsAt: number;
  cancelled: number;
  booked: number;
  /** Still on the waitlist when it started. */
  waiting: number;
  /** Spots given up after the cutoff, except ones that were only just taken. */
  late: number;
  /** How many were checked in. Null if nobody kept track. */
  came: number | null;
  /** Of those, how many hadn't booked. */
  walkIns: number;
  /** Whether its series goes on. */
  current: number;
}

export interface Totals {
  sessions: number;
  spots: number;
  booked: number;
  waiting: number;
  late: number;
  /** Had booked a spot in a session where staff kept track of who came. */
  expected: number;
  /** Of those, how many didn't come. */
  missed: number;
}

/** The same weekly time, over all the weeks looked at. */
export interface Slot extends Totals {
  key: string;
  title: string;
  /** Monday = 1. */
  weekday: number;
  minutes: number;
  /** How many times staff kept track of who came. */
  tracked: number;
  /** How many times every spot was taken. */
  full: number;
  /** How many times fewer people booked than it takes to run. */
  short: number;
  minimum: number | null;
  current: boolean;
}

export type Idea =
  | { kind: 'full'; slot: Slot; /** The nearest time that day with room, if it's close. */ room: Slot | null }
  | { kind: 'short' | 'quiet' | 'missed'; slot: Slot };

/** With fewer times than this, a pattern may only be chance. */
const ENOUGH = 3;
/** Emptier than this is quiet. */
const QUIET = 0.4;
/** More no-shows than this are worth doing something about. */
const MISSED = 0.2;
/** Fuller than this has no room to speak of. */
const ROOMY = 0.7;
/** Someone who comes at 6 AM won't come at noon instead. */
const CLOSE_MINUTES = 3 * 60;
const MOST_IDEAS = 3;

const none = (): Totals => ({ sessions: 0, spots: 0, booked: 0, waiting: 0, late: 0, expected: 0, missed: 0 });

function add(totals: Totals, { capacity, booked, waiting, late, came, walkIns }: Held) {
  totals.sessions += 1;
  totals.spots += capacity;
  totals.booked += booked;
  totals.waiting += waiting;
  totals.late += late;
  if (came !== null) {
    totals.expected += booked - walkIns;
    totals.missed += booked - came;
  }
}

const sum = (sessions: Held[]) => {
  const totals = none();
  for (const session of sessions) add(totals, session);
  return totals;
};

function findIdeas(slots: Slot[]): Idea[] {
  const known = slots.filter(slot => slot.current && slot.sessions >= ENOUGH);
  const full = known
    .filter(slot => slot.full / slot.sessions >= 0.5 && slot.waiting >= slot.sessions)
    .sort((a, b) => b.waiting / b.sessions - a.waiting / a.sessions)
    .map((slot): Idea => {
      const away = (other: Slot) => Math.abs(other.minutes - slot.minutes);
      const [room = null] = known
        .filter(
          other =>
            other !== slot && other.weekday === slot.weekday && away(other) <= CLOSE_MINUTES && fill(other) < ROOMY,
        )
        .sort((a, b) => away(a) - away(b));
      return { kind: 'full', slot, room };
    });
  const isShort = (slot: Slot) => slot.short / slot.sessions >= 1 / 3;
  const empty = known
    .filter(slot => isShort(slot) || fill(slot) < QUIET)
    .sort((a, b) => fill(a) - fill(b))
    .map((slot): Idea => ({ kind: isShort(slot) ? 'short' : 'quiet', slot }));
  const missed = known
    .filter(slot => slot.tracked >= ENOUGH && slot.missed / slot.expected > MISSED)
    .sort((a, b) => b.missed / b.expected - a.missed / a.expected)
    .map((slot): Idea => ({ kind: 'missed', slot }));
  return [full, empty, missed].flatMap(ideas => ideas.slice(0, MOST_IDEAS));
}

/** `from` and `today` are club-local dates. Sessions before `from` are only for comparison. */
export function summarize(all: Held[], timeZone: string, from: string, weeks: number) {
  const held = all.filter(session => !session.cancelled);
  const now = held.filter(session => session.localDate >= from);

  const slots = new Map<string, Slot>();
  for (const session of now) {
    const weekday = Temporal.PlainDate.from(session.localDate).dayOfWeek;
    const minutes = minutesOf(session.startsAt, timeZone);
    const key = `${weekday} ${minutes} ${session.title}`;
    let slot = slots.get(key);
    if (!slot) {
      slot = {
        ...none(),
        key,
        title: session.title,
        weekday,
        minutes,
        tracked: 0,
        full: 0,
        short: 0,
        minimum: null,
        current: false,
      };
      slots.set(key, slot);
    }
    add(slot, session);
    if (session.came !== null) slot.tracked += 1;
    if (session.booked >= session.capacity) slot.full += 1;
    if (session.minimum !== null && session.booked < session.minimum) slot.short += 1;
    slot.minimum = session.minimum;
    slot.current ||= Boolean(session.current);
  }
  const sorted = [...slots.values()].sort(
    (a, b) => a.weekday - b.weekday || a.minutes - b.minutes || a.title.localeCompare(b.title),
  );

  const days = [1, 2, 3, 4, 5, 6, 7]
    .map(weekday => {
      const mine = now.filter(({ localDate }) => Temporal.PlainDate.from(localDate).dayOfWeek === weekday);
      return { weekday, ...sum(mine), dates: new Set(mine.map(({ localDate }) => localDate)).size };
    })
    .filter(day => day.sessions > 0);

  const hosts = [...Map.groupBy(now, session => session.hostId).values()]
    .map(sessions => ({
      id: sessions[0]!.hostId,
      name: sessions[0]!.host,
      ...sum(sessions),
      hours: sessions.reduce((total, { startsAt, endsAt }) => total + (endsAt - startsAt) / 3_600_000, 0),
    }))
    .sort((a, b) => b.hours - a.hours);

  // Never more bars than fit with a number on each.
  const span = weeks > 13 ? 2 : 1;
  const trend = Array.from({ length: weeks / span }, (_, i) => {
    const start = Temporal.PlainDate.from(from).add({ weeks: i * span });
    const [first, last] = [start.toString(), start.add({ days: span * 7 - 1 }).toString()];
    return { first, last, ...sum(now.filter(({ localDate }) => localDate >= first && localDate <= last)) };
  });

  // Half a period from before the club had a schedule would make any growth look enormous.
  const secondWeek = Temporal.PlainDate.from(from)
    .subtract({ weeks: weeks - 1 })
    .toString();
  return {
    totals: sum(now),
    /** The same number of weeks right before, if there was a schedule all along. */
    before: held.some(({ localDate }) => localDate < secondWeek)
      ? sum(held.filter(({ localDate }) => localDate < from))
      : null,
    cancelled: all.filter(session => session.cancelled && session.localDate >= from).length,
    slots: sorted,
    days,
    hosts,
    trend,
    ideas: findIdeas(sorted),
  };
}

/** The last whole weeks up to yesterday, next to as many before those. */
export async function insights(db: D1Database, timeZone: string, weeks: number, now: Date) {
  const today = clubToday(timeZone, now);
  const from = Temporal.PlainDate.from(today).subtract({ weeks });
  const { results } = await db
    .prepare(
      `SELECT s.title, s.host_id AS hostId, u.name AS host, s.capacity, s.minimum, s.local_date AS localDate,
         s.starts_at AS startsAt, s.ends_at AS endsAt, s.status = 'cancelled' AS cancelled,
         count(CASE WHEN b.status = 'booked' THEN 1 END) AS booked,
         count(CASE WHEN b.status = 'waitlisted' THEN 1 END) AS waiting,
         count(CASE WHEN b.gave_up_spot AND NOT b.free_cancel AND b.cancelled_at >= s.starts_at
           - coalesce((SELECT cancel_hours FROM club_settings), ${newClub.cancelHours}) * 3600000
           AND ${pastGrace(takenAt('b'), 'b.cancelled_at')} THEN 1 END) AS late,
         iif(${keptTrack('s')}, count(CASE WHEN b.status = 'booked' THEN b.came_at END), NULL) AS came,
         count(CASE WHEN b.status = 'booked' AND b.walk_in THEN 1 END) AS walkIns,
         t.id IS NOT NULL AND (t.ends_on IS NULL OR t.ends_on >= ?2) AS current
       FROM session s
       LEFT JOIN auth_user u ON u.id = s.host_id
       LEFT JOIN session_template t ON t.id = s.template_id
       LEFT JOIN booking b ON b.session_id = s.id
       WHERE s.local_date >= ?1 AND s.local_date < ?2
       GROUP BY s.id ORDER BY s.starts_at`,
    )
    .bind(from.subtract({ weeks }).toString(), today)
    .all<Held>();
  return summarize(results, timeZone, from.toString(), weeks);
}
