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

/** Moves people off the waitlist, oldest first, into whatever spots are free. */
function promote(db: D1Database, sessionId: number, now: Date) {
  return db
    .prepare(
      `UPDATE booking SET status = 'booked', promoted_at = ?2
       WHERE id IN (
         SELECT id FROM booking WHERE session_id = ?1 AND status = 'waitlisted' ORDER BY id
         LIMIT max(0,
           coalesce((SELECT capacity FROM session WHERE id = ?1 AND status = 'scheduled' AND starts_at > ?2), 0)
           - (SELECT count(*) FROM booking WHERE session_id = ?1 AND status = 'booked')))
       RETURNING member_id AS memberId`,
    )
    .bind(sessionId, now.getTime());
}

const memberIds = (result: D1Result | undefined) =>
  ((result?.results ?? []) as { memberId: string }[]).map(row => row.memberId);

/** A session's host can't take a spot in it, or wait for one. */
export async function book(db: D1Database, sessionId: number, memberId: string, now: Date): Promise<BookResult> {
  const row = await db
    .prepare(
      `INSERT INTO booking (session_id, member_id, status, created_at)
       SELECT s.id, ?2,
         CASE WHEN (SELECT count(*) FROM booking WHERE session_id = s.id AND status <> 'cancelled') < s.capacity
           THEN 'booked' ELSE 'waitlisted' END,
         ?3
       FROM session s
       WHERE s.id = ?1 AND s.status = 'scheduled' AND s.starts_at > ?3 AND s.host_id IS NOT ?2
       ON CONFLICT DO NOTHING
       RETURNING status`,
    )
    .bind(sessionId, memberId, now.getTime())
    .first<{ status: 'booked' | 'waitlisted' }>();
  if (row) return { ok: true, status: row.status };

  const session = await db
    .prepare(`SELECT status, starts_at AS startsAt, host_id AS hostId FROM session WHERE id = ?`)
    .bind(sessionId)
    .first<{ status: string; startsAt: number; hostId: string | null }>();
  if (!session) return { ok: false, reason: 'not-found' };
  if (session.status === 'cancelled') return { ok: false, reason: 'cancelled' };
  if (session.startsAt <= now.getTime()) return { ok: false, reason: 'started' };
  if (session.hostId === memberId) return { ok: false, reason: 'hosting' };
  return { ok: false, reason: 'already-booked' };
}

/** `promoted` lists the members who just got a spot, so they can be told. */
export async function cancelBooking(
  db: D1Database,
  sessionId: number,
  memberId: string,
  now: Date,
): Promise<{ cancelled: boolean; promoted: string[] }> {
  const [cancelled, promoted] = await db.batch([
    db
      .prepare(
        `UPDATE booking SET status = 'cancelled', cancelled_at = ?3
         WHERE session_id = ?1 AND member_id = ?2 AND status <> 'cancelled'
           AND EXISTS (SELECT 1 FROM session WHERE id = ?1 AND starts_at > ?3)
         RETURNING member_id AS memberId`,
      )
      .bind(sessionId, memberId, now.getTime()),
    promote(db, sessionId, now),
  ]);
  return { cancelled: memberIds(cancelled).length > 0, promoted: memberIds(promoted) };
}

/** Lowering capacity never removes anyone who already has a spot. */
export async function setCapacity(
  db: D1Database,
  sessionId: number,
  capacity: number,
  now: Date,
): Promise<{ promoted: string[] }> {
  const [, promoted] = await db.batch([
    db.prepare(`UPDATE session SET capacity = ?2 WHERE id = ?1`).bind(sessionId, capacity),
    promote(db, sessionId, now),
  ]);
  return { promoted: memberIds(promoted) };
}
