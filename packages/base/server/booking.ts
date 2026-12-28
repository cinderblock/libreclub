/**
 * Booking and waitlists.
 *
 * D1 runs every write for a database one at a time, and a batch is one transaction. Each function here
 * decides and writes in a single statement or batch, so two people can't take the same last spot.
 * Don't split a check from its write.
 */
import { whoWasAdded, type Added } from './attendance';
import { hasRoom, paidWith, pastCutoff, pastGrace, takenAt, whyBarred, type Barred } from './allowance';

export type BookResult =
  | { ok: true; status: 'booked' | 'waitlisted' }
  | {
      ok: false;
      reason: 'already-booked' | 'not-found' | 'cancelled' | 'started' | 'hosting' | Barred;
    };

/**
 * Whether a session is still far enough off to move people up without asking them. `now` is an SQL parameter.
 * Closer than that, someone might not see the news in time, so a free spot is offered to everyone waiting.
 */
export const promotes = (session: string, now: string) =>
  `(${session}.starts_at > ${now} + coalesce((SELECT offer_minutes FROM club_settings), 60) * 60000)`;

/** Moves people off the waitlist, oldest first, into whatever spots are free. Skips anyone who can't have it. */
function promote(db: D1Database, sessionId: number, now: Date) {
  return db
    .prepare(
      `UPDATE booking SET status = 'booked', promoted_at = ?2,
         free_cancel = (SELECT ${pastCutoff('s', '?2')} FROM session s WHERE s.id = ?1),
         pack_id = (SELECT ${paidWith('booking.member_id', 's')} FROM session s WHERE s.id = ?1)
       WHERE id IN (
         SELECT b.id FROM booking b JOIN session mine ON mine.id = b.session_id
         WHERE b.session_id = ?1 AND b.status = 'waitlisted' AND ${hasRoom('b.member_id', 'mine')} ORDER BY b.id
         LIMIT max(0,
           coalesce((SELECT s.capacity FROM session s
             WHERE s.id = ?1 AND s.status = 'scheduled' AND ${promotes('s', '?2')}), 0)
           - (SELECT count(*) FROM booking WHERE session_id = ?1 AND status = 'booked')))
       RETURNING member_id AS memberId`,
    )
    .bind(sessionId, now.getTime());
}

/** Everyone waiting who can take it, if there's a free spot that nobody was moved into. Run it after `promote`. */
function waitingForOpenSpot(db: D1Database, sessionId: number, now: Date) {
  return db
    .prepare(
      `SELECT b.member_id AS memberId FROM booking b JOIN session s ON s.id = b.session_id
       WHERE s.id = ?1 AND s.status = 'scheduled' AND s.starts_at > ?2 AND b.status = 'waitlisted'
         AND ${hasRoom('b.member_id', 's')}
         AND (SELECT count(*) FROM booking WHERE session_id = ?1 AND status = 'booked') < s.capacity`,
    )
    .bind(sessionId, now.getTime());
}

const memberIds = (result: D1Result | undefined) =>
  ((result?.results ?? []) as { memberId: string }[]).map(row => row.memberId);

/**
 * Takes a free spot, or a place on the waitlist. Someone already waiting takes the spot they were offered.
 * A session's host can't take a spot in it, or wait for one. Neither can someone without room in their week who
 * has no pack for it.
 */
export async function book(db: D1Database, sessionId: number, memberId: string, now: Date): Promise<BookResult> {
  const [taken, added] = await db.batch<{ status: 'booked' | 'waitlisted' }>([
    db
      .prepare(
        `UPDATE booking SET status = 'booked', promoted_at = ?3,
           pack_id = (SELECT ${paidWith('?2', 's')} FROM session s WHERE s.id = ?1)
         WHERE session_id = ?1 AND member_id = ?2 AND status = 'waitlisted' AND EXISTS (
           SELECT 1 FROM session s
           WHERE s.id = ?1 AND s.status = 'scheduled' AND s.starts_at > ?3 AND s.host_id IS NOT ?2
             AND ${hasRoom('?2', 's')}
             AND (SELECT count(*) FROM booking WHERE session_id = ?1 AND status = 'booked') < s.capacity)
         RETURNING status`,
      )
      .bind(sessionId, memberId, now.getTime()),
    db
      .prepare(
        `INSERT INTO booking (session_id, member_id, status, created_at, pack_id)
         SELECT s.id, ?2,
           CASE WHEN (SELECT count(*) FROM booking WHERE session_id = s.id AND status = 'booked') < s.capacity
             THEN 'booked' ELSE 'waitlisted' END,
           ?3,
           CASE WHEN (SELECT count(*) FROM booking WHERE session_id = s.id AND status = 'booked') < s.capacity
             THEN ${paidWith('?2', 's')} END
         FROM session s
         WHERE s.id = ?1 AND s.status = 'scheduled' AND s.starts_at > ?3 AND s.host_id IS NOT ?2
           AND ${hasRoom('?2', 's')}
         ON CONFLICT DO NOTHING
         RETURNING status`,
      )
      .bind(sessionId, memberId, now.getTime()),
  ]);
  const row = taken!.results[0] ?? added!.results[0];
  if (row) return { ok: true, status: row.status };

  const session = await db
    .prepare(
      `SELECT s.status, s.starts_at AS startsAt, s.host_id AS hostId, ${hasRoom('?2', 's')} AS room,
         (SELECT ${whyBarred('m', 's')} FROM member m WHERE m.id = ?2) AS barred,
         (SELECT status FROM booking WHERE session_id = ?1 AND member_id = ?2 AND status <> 'cancelled') AS mine
       FROM session s WHERE s.id = ?1`,
    )
    .bind(sessionId, memberId)
    .first<{
      status: string;
      startsAt: number;
      hostId: string | null;
      room: number;
      barred: Barred;
      mine: string | null;
    }>();
  if (!session) return { ok: false, reason: 'not-found' };
  if (session.status === 'cancelled') return { ok: false, reason: 'cancelled' };
  if (session.startsAt <= now.getTime()) return { ok: false, reason: 'started' };
  if (session.hostId === memberId) return { ok: false, reason: 'hosting' };
  if (session.mine !== 'booked' && !session.room) return { ok: false, reason: session.barred };
  // Someone else took the open spot first.
  if (session.mine === 'waitlisted') return { ok: true, status: 'waitlisted' };
  return { ok: false, reason: 'already-booked' };
}

/**
 * What a member should know before giving up a spot, or null if there's nothing: that it goes to someone `waiting`
 * right away, or that it still `counts` toward their week or pack.
 */
export async function beforeCancelling(db: D1Database, sessionId: number, memberId: string, now: Date) {
  const row = await db
    .prepare(
      `SELECT ${promotes('s', '?3')}
           -- Staff can add people past the last spot, and then nobody moves up.
           AND (SELECT count(*) FROM booking WHERE session_id = s.id AND status = 'booked') <= s.capacity
           AND EXISTS (
           SELECT 1 FROM booking b
           WHERE b.session_id = s.id AND b.status = 'waitlisted' AND ${hasRoom('b.member_id', 's')}) AS waiting,
         (m.weekly_limit IS NOT NULL OR mine.pack_id IS NOT NULL) AND NOT mine.free_cancel AND ${pastCutoff('s', '?3')}
           AND ${pastGrace(takenAt('mine'), '?3')} AND NOT EXISTS (
           SELECT 1 FROM booking b WHERE b.session_id = s.id AND b.member_id = m.id AND b.counts = 1) AS counts
       FROM booking mine JOIN session s ON s.id = mine.session_id JOIN member m ON m.id = mine.member_id
       WHERE mine.session_id = ?1 AND mine.member_id = ?2 AND mine.status = 'booked' AND mine.came_at IS NULL`,
    )
    .bind(sessionId, memberId, now.getTime())
    .first<{ waiting: number; counts: number }>();
  return row && (row.waiting || row.counts) ? { waiting: Boolean(row.waiting), counts: Boolean(row.counts) } : null;
}

/** Members who have to be told about a free spot: `promoted` just got one, and `offered` can still take one. */
export interface Moved {
  promoted: string[];
  offered: string[];
}

/** Nobody can give up a spot once staff have checked them in: `here` says that's why. */
export async function cancelBooking(
  db: D1Database,
  sessionId: number,
  memberId: string,
  now: Date,
): Promise<{ cancelled: boolean; here: boolean } & Moved> {
  const [before, cancelled, promoted, waiting] = await db.batch([
    db
      .prepare(
        `SELECT status, came_at IS NOT NULL AS here FROM booking
         WHERE session_id = ?1 AND member_id = ?2 AND status <> 'cancelled'`,
      )
      .bind(sessionId, memberId),
    db
      .prepare(
        `UPDATE booking SET status = 'cancelled', cancelled_at = ?3, gave_up_spot = status = 'booked',
           counts = status = 'booked' AND NOT free_cancel
             AND (pack_id IS NOT NULL OR (SELECT weekly_limit FROM member WHERE id = ?2) IS NOT NULL)
             AND ${pastGrace(takenAt('booking'), '?3')}
             AND (SELECT ${pastCutoff('s', '?3')} FROM session s WHERE s.id = ?1)
         WHERE session_id = ?1 AND member_id = ?2 AND status <> 'cancelled' AND came_at IS NULL
           AND EXISTS (SELECT 1 FROM session WHERE id = ?1 AND starts_at > ?3)
         RETURNING member_id AS memberId`,
      )
      .bind(sessionId, memberId, now.getTime()),
    promote(db, sessionId, now),
    waitingForOpenSpot(db, sessionId, now),
  ]);
  const done = memberIds(cancelled).length > 0;
  // Leaving the waitlist frees no spot, so there's nothing new to offer.
  const had = before!.results[0] as { status: string; here: number } | undefined;
  const freed = done && had?.status === 'booked';
  return {
    cancelled: done,
    here: Boolean(had?.here),
    promoted: memberIds(promoted),
    offered: freed ? memberIds(waiting) : [],
  };
}

/**
 * Staff give someone a spot before the start, even when it's full or they couldn't have booked it themselves. Answers
 * null if they have one, are the host, or it has started.
 */
export async function addAhead(db: D1Database, sessionId: number, memberId: string, now: Date): Promise<Added | null> {
  const values = [sessionId, memberId, now.getTime()];
  const [waited, added, found] = await db.batch([
    db
      .prepare(
        `UPDATE booking SET status = 'booked', added = 1, promoted_at = ?3,
           free_cancel = (SELECT ${pastCutoff('s', '?3')} FROM session s WHERE s.id = ?1),
           pack_id = (SELECT ${paidWith('?2', 's')} FROM session s WHERE s.id = ?1)
         WHERE session_id = ?1 AND member_id = ?2 AND status = 'waitlisted' AND EXISTS (
           SELECT 1 FROM session s WHERE s.id = ?1 AND s.status = 'scheduled' AND s.starts_at > ?3)`,
      )
      .bind(...values),
    db
      .prepare(
        `INSERT INTO booking (session_id, member_id, status, created_at, added, free_cancel, pack_id)
         SELECT s.id, m.id, 'booked', ?3, 1, ${pastCutoff('s', '?3')}, ${paidWith('m.id', 's')}
         FROM session s JOIN member m ON m.id = ?2
         WHERE s.id = ?1 AND s.status = 'scheduled' AND s.starts_at > ?3 AND s.host_id IS NOT m.id AND NOT m.removed
         ON CONFLICT DO NOTHING`,
      )
      .bind(...values),
    whoWasAdded(db, sessionId, memberId),
  ]);
  return waited!.meta.changes + added!.meta.changes > 0 ? (found!.results[0] as Added) : null;
}

/**
 * Staff take someone's spot away before the start. It never counts against them, and `putBack` undoes it. Whoever
 * staff had moved up from the waitlist past the limit goes back there instead, which is what `waiting` says.
 */
export async function takeOff(
  db: D1Database,
  sessionId: number,
  memberId: string,
  now: Date,
): Promise<{ done: boolean; waiting: boolean } & Moved> {
  const mine = `session_id = ?1 AND member_id = ?2 AND status = 'booked' AND came_at IS NULL
    AND EXISTS (SELECT 1 FROM session WHERE id = ?1 AND status = 'scheduled' AND starts_at > ?3)`;
  const values = [sessionId, memberId, now.getTime()];
  const [back, left, promoted, waiting] = await db.batch([
    db
      .prepare(
        `UPDATE booking SET status = 'waitlisted', added = 0, promoted_at = NULL, free_cancel = 0, pack_id = NULL
         WHERE ${mine} AND added = 1 AND promoted_at IS NOT NULL
           AND (SELECT count(*) FROM booking o WHERE o.session_id = ?1 AND o.status = 'booked')
             > (SELECT capacity FROM session WHERE id = ?1)`,
      )
      .bind(...values),
    db
      .prepare(`UPDATE booking SET status = 'cancelled', cancelled_at = ?3, taken_off_at = ?3 WHERE ${mine}`)
      .bind(...values),
    promote(db, sessionId, now),
    waitingForOpenSpot(db, sessionId, now),
  ]);
  const done = left!.meta.changes + back!.meta.changes > 0;
  return {
    done,
    waiting: back!.meta.changes > 0,
    promoted: memberIds(promoted),
    offered: done ? memberIds(waiting).filter(id => id !== memberId) : [],
  };
}

/** Whether someone was taken off, and has done nothing about this session since. `booking` is SQL. */
export const isTakenOff = (booking: string) =>
  `(${booking}.taken_off_at IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM booking later
    WHERE later.session_id = ${booking}.session_id AND later.member_id = ${booking}.member_id AND later.id > ${booking}.id))`;

/** Undoes `takeOff`, even when someone else has the spot by now. Answers whether it could be done. */
export async function putBack(db: D1Database, sessionId: number, memberId: string, now: Date) {
  const { meta } = await db
    .prepare(
      `UPDATE booking SET status = 'booked', cancelled_at = NULL, taken_off_at = NULL,
         free_cancel = free_cancel OR (SELECT ${pastCutoff('s', '?3')} FROM session s WHERE s.id = ?1),
         pack_id = (SELECT ${paidWith('?2', 's')} FROM session s WHERE s.id = ?1)
       WHERE session_id = ?1 AND member_id = ?2 AND ${isTakenOff('booking')}
         AND EXISTS (SELECT 1 FROM member WHERE id = ?2 AND NOT removed)
         AND EXISTS (SELECT 1 FROM session s
           WHERE s.id = ?1 AND s.status = 'scheduled' AND s.starts_at > ?3 AND s.host_id IS NOT ?2)`,
    )
    .bind(sessionId, memberId, now.getTime())
    .run();
  return meta.changes > 0;
}

/** Lowering capacity never removes anyone who already has a spot. */
export async function setCapacity(db: D1Database, sessionId: number, capacity: number, now: Date): Promise<Moved> {
  const [before, , promoted, waiting] = await db.batch([
    db.prepare(`SELECT capacity FROM session WHERE id = ?`).bind(sessionId),
    db.prepare(`UPDATE session SET capacity = ?2 WHERE id = ?1`).bind(sessionId, capacity),
    promote(db, sessionId, now),
    waitingForOpenSpot(db, sessionId, now),
  ]);
  const old = before!.results[0] as { capacity: number } | undefined;
  return { promoted: memberIds(promoted), offered: old && capacity > old.capacity ? memberIds(waiting) : [] };
}

/** Answers once per session, the first time enough people have booked. */
export async function reachedMinimum(db: D1Database, sessionId: number, now: Date) {
  return db
    .prepare(
      `UPDATE session SET minimum_told_at = ?2
       WHERE id = ?1 AND minimum_told_at IS NULL AND host_id IS NOT NULL AND status = 'scheduled'
         AND (SELECT count(*) FROM booking WHERE session_id = ?1 AND status = 'booked') >= minimum
       RETURNING host_id AS hostId, minimum`,
    )
    .bind(sessionId, now.getTime())
    .first<{ hostId: string; minimum: number }>();
}

/** Members whose reminder is due, by session, each only once. Whoever books later than that isn't reminded. */
export async function takeReminders(db: D1Database, now: Date) {
  const { results } = await db
    .prepare(
      `UPDATE booking SET reminded_at = ?1 WHERE id IN (
         SELECT b.id FROM session s JOIN booking b ON b.session_id = s.id JOIN member m ON m.id = b.member_id
         WHERE s.starts_at > ?1 AND s.starts_at <= ?1 + 86400000 AND s.status = 'scheduled'
           AND b.status = 'booked' AND b.reminded_at IS NULL
           AND s.starts_at - m.reminder_minutes * 60000 <= ?1
           AND coalesce(b.promoted_at, b.created_at) < s.starts_at - m.reminder_minutes * 60000)
       RETURNING session_id AS sessionId, member_id AS memberId`,
    )
    .bind(now.getTime())
    .all<{ sessionId: number; memberId: string }>();
  return Map.groupBy(results, row => row.sessionId);
}
