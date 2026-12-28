/**
 * Visitors: people staff add to a session by name, without making them a member first.
 *
 * They are members with no membership and no packs, so everything about booking works the same for them, but they can't
 * book by themselves. They stop being visitors when staff give them a membership. Staff may not know their email
 * address. Sign-in needs one for everybody, so they get a made-up one that's never shown or written to.
 */
import modules from '#modules';
import { z } from 'zod';
import { isRealEmail, NO_EMAIL } from './no-email';

export const personName = z.string().trim().min(1, 'Enter a name.').max(80);
export const emailAddress = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.'));

export const visitorSchema = z.object({
  name: personName,
  /** Can be empty. */
  email: z
    .string()
    .trim()
    .transform(email => email || null)
    .pipe(emailAddress.nullable()),
});

/**
 * Answers who to add to the session: a new visitor, or whoever has that email address already (`known`). Null if the
 * session isn't on, and then nobody new is saved.
 */
export async function addVisitor(
  db: D1Database,
  sessionId: number,
  { name, email }: z.infer<typeof visitorSchema>,
): Promise<{ id: string; known: boolean } | null> {
  const id = crypto.randomUUID();
  const address = email ?? id + NO_EMAIL;
  const [, , found] = await db.batch<{ id: string }>([
    db
      .prepare(
        `INSERT INTO auth_user (id, name, email)
         SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM session WHERE id = ?4 AND status = 'scheduled')
         ON CONFLICT DO NOTHING`,
      )
      .bind(id, name, address, sessionId),
    db.prepare(`INSERT INTO member (id, visitor, weekly_limit) SELECT id, 1, 0 FROM auth_user WHERE id = ?`).bind(id),
    db.prepare(`SELECT m.id FROM member m JOIN auth_user u ON u.id = m.id WHERE u.email = ?`).bind(address),
  ]);
  const person = found!.results[0];
  return person ? { id: person.id, known: person.id !== id } : null;
}

/**
 * Takes a visitor off every list, and erases who they were. What they came to still counts them. Answers whether it
 * could be done: not while they have a spot in something that isn't over, or are waiting for one.
 */
export async function removeVisitor(db: D1Database, memberId: string, now: Date) {
  const gone = `EXISTS (SELECT 1 FROM member WHERE id = ?1 AND removed)`;
  const [removed] = await db.batch([
    db
      .prepare(
        `UPDATE member SET removed = 1 WHERE id = ?1 AND visitor AND role = 'member' AND NOT removed AND NOT EXISTS (
           SELECT 1 FROM booking b JOIN session s ON s.id = b.session_id
           WHERE b.member_id = ?1 AND b.status <> 'cancelled' AND s.status = 'scheduled' AND s.ends_at > ?2)
           ${modules.map(module => (module.comingUp ? `AND NOT ${module.comingUp('?1', '?2')}` : '')).join('\n')}`,
      )
      .bind(memberId, now.getTime()),
    db
      .prepare(`UPDATE auth_user SET name = 'Former visitor', email = id || '${NO_EMAIL}' WHERE id = ?1 AND ${gone}`)
      .bind(memberId),
    // Signs them out, if they ever signed in.
    ...['auth_session', 'auth_passkey', 'auth_account'].map(table =>
      db.prepare(`DELETE FROM ${table} WHERE user_id = ?1 AND ${gone}`).bind(memberId),
    ),
  ]);
  return removed!.meta.changes > 0;
}

/** For someone without an email address. Answers whether it was free, and they had none. */
export async function giveEmail(db: D1Database, memberId: string, email: string) {
  const { meta } = await db
    .prepare(`UPDATE OR IGNORE auth_user SET email = ?2 WHERE id = ?1 AND NOT (${isRealEmail('email')})`)
    .bind(memberId, email)
    .run();
  return meta.changes > 0;
}
