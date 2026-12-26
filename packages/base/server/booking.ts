/**
 * Booking and waitlists.
 *
 * D1 runs every write for a database one at a time, and a batch is one transaction. Each function here
 * decides and writes in a single statement or batch, so two people can't take the same last spot.
 * Don't split a check from its write.
 */

export type BookResult =
  | { ok: true; status: 'booked' | 'waitlisted' }
  | { ok: false; reason: 'already-booked' | 'not-found' | 'cancelled' | 'started' | 'hosting' };

/**
 * Whether a session is still far enough off to move people up without asking them. `now` is an SQL parameter.
 * Closer than that, someone might not see the news in time, so a free spot is offered to everyone waiting.
 */
export const promotes = (session: string, now: string) =>
  `(${session}.starts_at > ${now} + coalesce((SELECT offer_minutes FROM club_settings), 60) * 60000)`;

/** Moves people off the waitlist, oldest first, into whatever spots are free. */
function promote(db: D1Database, sessionId: number, now: Date) {
  return db
    .prepare(
      `UPDATE booking SET status = 'booked', promoted_at = ?2
       WHERE id IN (
         SELECT id FROM booking WHERE session_id = ?1 AND status = 'waitlisted' ORDER BY id
         LIMIT max(0,
           coalesce((SELECT s.capacity FROM session s
             WHERE s.id = ?1 AND s.status = 'scheduled' AND ${promotes('s', '?2')}), 0)
           - (SELECT count(*) FROM booking WHERE session_id = ?1 AND status = 'booked')))
       RETURNING member_id AS memberId`,
    )
    .bind(sessionId, now.getTime());
}

/** Everyone waiting, if there's a free spot that nobody was moved into. Run it after `promote`. */
function waitingForOpenSpot(db: D1Database, sessionId: number, now: Date) {
  return db
    .prepare(
      `SELECT b.member_id AS memberId FROM booking b JOIN session s ON s.id = b.session_id
       WHERE s.id = ?1 AND s.status = 'scheduled' AND s.starts_at > ?2 AND b.status = 'waitlisted'
         AND (SELECT count(*) FROM booking WHERE session_id = ?1 AND status = 'booked') < s.capacity`,
    )
    .bind(sessionId, now.getTime());
}

const memberIds = (result: D1Result | undefined) =>
  ((result?.results ?? []) as { memberId: string }[]).map(row => row.memberId);

/**
 * Takes a free spot, or a place on the waitlist. Someone already waiting takes the spot they were offered.
 * A session's host can't take a spot in it, or wait for one.
 */
export async function book(db: D1Database, sessionId: number, memberId: string, now: Date): Promise<BookResult> {
  const [taken, added] = await db.batch<{ status: 'booked' | 'waitlisted' }>([
    db
      .prepare(
        `UPDATE booking SET status = 'booked', promoted_at = ?3
         WHERE session_id = ?1 AND member_id = ?2 AND status = 'waitlisted' AND EXISTS (
           SELECT 1 FROM session s
           WHERE s.id = ?1 AND s.status = 'scheduled' AND s.starts_at > ?3 AND s.host_id IS NOT ?2
             AND (SELECT count(*) FROM booking WHERE session_id = ?1 AND status = 'booked') < s.capacity)
         RETURNING status`,
      )
      .bind(sessionId, memberId, now.getTime()),
    db
      .prepare(
        `INSERT INTO booking (session_id, member_id, status, created_at)
         SELECT s.id, ?2,
           CASE WHEN (SELECT count(*) FROM booking WHERE session_id = s.id AND status = 'booked') < s.capacity
             THEN 'booked' ELSE 'waitlisted' END,
           ?3
         FROM session s
         WHERE s.id = ?1 AND s.status = 'scheduled' AND s.starts_at > ?3 AND s.host_id IS NOT ?2
         ON CONFLICT DO NOTHING
         RETURNING status`,
      )
      .bind(sessionId, memberId, now.getTime()),
  ]);
  const row = taken!.results[0] ?? added!.results[0];
  if (row) return { ok: true, status: row.status };

  const session = await db
    .prepare(
      `SELECT status, starts_at AS startsAt, host_id AS hostId, EXISTS (
         SELECT 1 FROM booking WHERE session_id = ?1 AND member_id = ?2 AND status = 'waitlisted') AS waiting
       FROM session WHERE id = ?1`,
    )
    .bind(sessionId, memberId)
    .first<{ status: string; startsAt: number; hostId: string | null; waiting: number }>();
  if (!session) return { ok: false, reason: 'not-found' };
  if (session.status === 'cancelled') return { ok: false, reason: 'cancelled' };
  if (session.startsAt <= now.getTime()) return { ok: false, reason: 'started' };
  if (session.hostId === memberId) return { ok: false, reason: 'hosting' };
  // Someone else took the open spot first.
  if (session.waiting) return { ok: true, status: 'waitlisted' };
  return { ok: false, reason: 'already-booked' };
}

/** Members who have to be told about a free spot: `promoted` just got one, and `offered` can still take one. */
export interface Moved {
  promoted: string[];
  offered: string[];
}

export async function cancelBooking(
  db: D1Database,
  sessionId: number,
  memberId: string,
  now: Date,
): Promise<{ cancelled: boolean } & Moved> {
  const [before, cancelled, promoted, waiting] = await db.batch([
    db
      .prepare(`SELECT status FROM booking WHERE session_id = ?1 AND member_id = ?2 AND status <> 'cancelled'`)
      .bind(sessionId, memberId),
    db
      .prepare(
        `UPDATE booking SET status = 'cancelled', cancelled_at = ?3
         WHERE session_id = ?1 AND member_id = ?2 AND status <> 'cancelled'
           AND EXISTS (SELECT 1 FROM session WHERE id = ?1 AND starts_at > ?3)
         RETURNING member_id AS memberId`,
      )
      .bind(sessionId, memberId, now.getTime()),
    promote(db, sessionId, now),
    waitingForOpenSpot(db, sessionId, now),
  ]);
  const done = memberIds(cancelled).length > 0;
  // Leaving the waitlist frees no spot, so there's nothing new to offer.
  const freed = done && (before!.results[0] as { status: string }).status === 'booked';
  return { cancelled: done, promoted: memberIds(promoted), offered: freed ? memberIds(waiting) : [] };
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
