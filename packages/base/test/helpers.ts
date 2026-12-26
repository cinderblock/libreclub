import { env } from 'cloudflare:workers';

/** Sessions are three hours away unless a test says otherwise, so waitlists still move by themselves. */
export const NOW = new Date('2026-06-01T12:00:00Z');

export async function addMembers(...ids: string[]) {
  await env.DB.batch(
    ids.flatMap(id => [
      env.DB.prepare(`INSERT INTO auth_user (id, name, email) VALUES (?1, ?1, ?1 || '@example.com')`).bind(id),
      env.DB.prepare(`INSERT INTO member (id) VALUES (?)`).bind(id),
    ]),
  );
}

export async function addSession(capacity: number, startsAt = new Date(NOW.getTime() + 3 * 3_600_000), host?: string) {
  const row = await env.DB.prepare(
    `INSERT INTO session (title, capacity, local_date, starts_at, ends_at, host_id)
     VALUES ('Test', ?1, '2026-06-01', ?2, ?2 + 3600000, ?3) RETURNING id`,
  )
    .bind(capacity, startsAt.getTime(), host ?? null)
    .first<{ id: number }>();
  return row!.id;
}

export async function statuses(sessionId: number) {
  const { results } = await env.DB.prepare(
    `SELECT member_id AS id, status FROM booking WHERE session_id = ? AND status <> 'cancelled' ORDER BY booking.id`,
  )
    .bind(sessionId)
    .all<{ id: string; status: string }>();
  return Object.fromEntries(results.map(row => [row.id, row.status]));
}
