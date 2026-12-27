/**
 * Who showed up. Staff check people in on the session's page. Someone with a spot who isn't checked in only counts as
 * a no-show once anyone has been, or staff say that nobody came, because otherwise nobody was keeping track.
 */

/** People arrive before it starts. */
export const CHECK_IN_EARLY = 30 * 60_000;
/** How long after the end the schedule still links to it, if nobody was checked in by then. */
export const CHECK_IN_LATE = 2 * 3_600_000;

/** Whether staff kept track of who came. `session` is SQL. */
export const keptTrack = (session: string) =>
  `(${session}.nobody_came OR EXISTS (
    SELECT 1 FROM booking WHERE session_id = ${session}.id AND status = 'booked' AND came_at IS NOT NULL))`;

const open = `EXISTS (SELECT 1 FROM session WHERE id = ?1 AND status = 'scheduled' AND starts_at <= ?2)`;

/** Answers whether it could be done. */
export async function checkIn(db: D1Database, sessionId: number, memberId: string, came: boolean, now: Date) {
  const [changed] = await db.batch([
    db
      .prepare(
        `UPDATE booking SET came_at = iif(?4, coalesce(came_at, ?5), NULL)
         WHERE session_id = ?1 AND member_id = ?3 AND status = 'booked' AND ${open}`,
      )
      .bind(sessionId, now.getTime() + CHECK_IN_EARLY, memberId, came ? 1 : 0, now.getTime()),
    db
      .prepare(
        `UPDATE session SET nobody_came = 0
         WHERE id = ? AND EXISTS (SELECT 1 FROM booking WHERE session_id = session.id AND came_at IS NOT NULL)`,
      )
      .bind(sessionId),
  ]);
  return changed!.meta.changes > 0;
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
