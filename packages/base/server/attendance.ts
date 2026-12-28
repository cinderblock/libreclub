/**
 * Who showed up. Staff check people in on the session's page. Someone with a spot who isn't checked in only counts as
 * a no-show once anyone has been, or staff say that nobody came, because otherwise nobody was keeping track.
 *
 * Someone who came without a spot is given one by checking them in, even when it's full or their week is used up:
 * they're already there, and staff decided to let them in.
 */
import { hasRoom, paidWith, whyBarred, type Barred } from './allowance';

/** People arrive before it starts. */
export const CHECK_IN_EARLY = 30 * 60_000;
/** How long after the end the schedule still links to it, if nobody was checked in by then. */
export const CHECK_IN_LATE = 2 * 3_600_000;

/** Whether staff kept track of who came. `session` is SQL. */
export const keptTrack = (session: string) =>
  `(${session}.nobody_came OR EXISTS (
    SELECT 1 FROM booking WHERE session_id = ${session}.id AND status = 'booked' AND came_at IS NOT NULL))`;

const open = `EXISTS (SELECT 1 FROM session WHERE id = ?1 AND status = 'scheduled' AND starts_at <= ?2)`;

/** Someone was checked in, so it's no longer true that nobody came. */
const someoneCame = (db: D1Database, sessionId: number) =>
  db
    .prepare(
      `UPDATE session SET nobody_came = 0
       WHERE id = ? AND EXISTS (SELECT 1 FROM booking WHERE session_id = session.id AND came_at IS NOT NULL)`,
    )
    .bind(sessionId);

/**
 * Answers whether it could be done. Unchecking someone who came without a spot takes it away again, because they
 * can't be a no-show. They go back to the waitlist if that's where they were.
 */
export async function checkIn(db: D1Database, sessionId: number, memberId: string, came: boolean, now: Date) {
  if (!came) {
    const mine = `session_id = ?1 AND member_id = ?2 AND status = 'booked' AND walk_in = 1`;
    const [left, back] = await db.batch([
      // `addWalkIn` made it, so it's as old as the check-in.
      db.prepare(`DELETE FROM booking WHERE ${mine} AND created_at = came_at`).bind(sessionId, memberId),
      db
        .prepare(`UPDATE booking SET status = 'waitlisted', walk_in = 0, came_at = NULL, pack_id = NULL WHERE ${mine}`)
        .bind(sessionId, memberId),
    ]);
    if (left!.meta.changes + back!.meta.changes > 0) return true;
  }
  const [changed] = await db.batch([
    db
      .prepare(
        `UPDATE booking SET came_at = iif(?4, coalesce(came_at, ?5), NULL)
         WHERE session_id = ?1 AND member_id = ?3 AND status = 'booked' AND ${open}`,
      )
      .bind(sessionId, now.getTime() + CHECK_IN_EARLY, memberId, came ? 1 : 0, now.getTime()),
    someoneCame(db, sessionId),
  ]);
  return changed!.meta.changes > 0;
}

/** Someone staff just gave a spot. */
export interface Added {
  id: string;
  name: string;
  /** What would have stopped them from booking it themselves, for staff to know. */
  over: Barred | null;
  /** The name of the pack it came from. */
  pack: string | null;
}

/** The answer for whoever just got a spot. Visitors aren't expected to have a pack. */
export const whoWasAdded = (db: D1Database, sessionId: number, memberId: string) =>
  db
    .prepare(
      `SELECT m.id, u.name, p.name AS pack,
         CASE WHEN p.id IS NULL AND NOT m.visitor AND NOT ${hasRoom('m.id', 's')} THEN ${whyBarred('m', 's')} END AS over
       FROM session s JOIN member m ON m.id = ?2 JOIN auth_user u ON u.id = m.id
         LEFT JOIN booking b ON b.session_id = s.id AND b.member_id = m.id AND b.status = 'booked'
         LEFT JOIN pack p ON p.id = b.pack_id
       WHERE s.id = ?1`,
    )
    .bind(sessionId, memberId);

/** Checks in someone without a spot. Answers null if they have one, are the host, or it isn't time yet. */
export async function addWalkIn(db: D1Database, sessionId: number, memberId: string, now: Date): Promise<Added | null> {
  const values = [sessionId, now.getTime() + CHECK_IN_EARLY, memberId, now.getTime()];
  // They count as reminded, because they're already there.
  const [waited, added, , found] = await db.batch([
    db
      .prepare(
        `UPDATE booking SET status = 'booked', walk_in = 1, came_at = ?4, reminded_at = ?4,
           pack_id = (SELECT ${paidWith('?3', 's')} FROM session s WHERE s.id = ?1)
         WHERE session_id = ?1 AND member_id = ?3 AND status = 'waitlisted' AND ${open}`,
      )
      .bind(...values),
    db
      .prepare(
        `INSERT INTO booking (session_id, member_id, status, created_at, came_at, reminded_at, walk_in, pack_id)
         SELECT s.id, m.id, 'booked', ?4, ?4, ?4, 1, ${paidWith('m.id', 's')} FROM session s JOIN member m ON m.id = ?3
         WHERE s.id = ?1 AND s.host_id IS NOT m.id AND NOT m.removed AND ${open}
         ON CONFLICT DO NOTHING`,
      )
      .bind(...values),
    someoneCame(db, sessionId),
    whoWasAdded(db, sessionId, memberId),
  ]);
  return waited!.meta.changes + added!.meta.changes > 0 ? (found!.results[0] as Added) : null;
}

export async function setNobodyCame(db: D1Database, sessionId: number, nobody: boolean, now: Date) {
  const { meta } = await db
    .prepare(
      `UPDATE session SET nobody_came = ?3 WHERE id = ?1 AND ${open}
         AND NOT EXISTS (SELECT 1 FROM booking WHERE session_id = ?1 AND status = 'booked' AND came_at IS NOT NULL)`,
    )
    .bind(sessionId, now.getTime(), nobody ? 1 : 0)
    .run();
  return meta.changes > 0;
}
