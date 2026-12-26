import { eq } from 'drizzle-orm';
import type { App } from './context';
import { session } from './schema';
import { sessionTime } from './time';

async function tell(app: App, memberIds: string[], subject: string, text: string) {
  if (memberIds.length === 0) return;
  // One JSON parameter, because D1 allows only 100 bound parameters per statement.
  const { results: people } = await app.d1
    .prepare(`SELECT email FROM auth_user WHERE id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(memberIds))
    .all<{ email: string }>();
  const results = await Promise.allSettled(people.map(p => app.email.send({ to: p.email, subject, text })));
  for (const result of results) if (result.status === 'rejected') console.error('Email failed', result.reason);
}

async function describe(app: App, sessionId: number) {
  const [row] = await app.db.select().from(session).where(eq(session.id, sessionId));
  if (!row) throw new Error(`No session ${sessionId}`);
  const { day, start } = sessionTime(row.startsAt, row.endsAt, app.club.timeZone);
  return { title: row.title, when: `${day} at ${start}`, url: `${app.origin}/sessions/${sessionId}` };
}

export async function tellPromoted(app: App, sessionId: number, memberIds: string[]) {
  if (memberIds.length === 0) return;
  const { title, when, url } = await describe(app, sessionId);
  await tell(
    app,
    memberIds,
    `You're in: ${title}, ${when}`,
    `A spot opened up at ${app.club.name}. You're off the waitlist for ${title} on ${when}.\n\nCan't make it? Cancel your spot here:\n${url}`,
  );
}

export async function tellCancelled(app: App, sessionId: number, memberIds: string[]) {
  if (memberIds.length === 0) return;
  const { title, when } = await describe(app, sessionId);
  await tell(
    app,
    memberIds,
    `Cancelled: ${title}, ${when}`,
    `${title} at ${app.club.name} on ${when} has been cancelled.\n\nSee the schedule:\n${app.origin}/schedule`,
  );
}

export async function tellSeriesEnded(app: App, title: string, memberIds: string[]) {
  await tell(
    app,
    memberIds,
    `${title} has ended`,
    `${title} is no longer on the schedule at ${app.club.name}. The upcoming ${app.club.words.session.many} you booked or were waiting for are cancelled.\n\nSee the schedule:\n${app.origin}/schedule`,
  );
}
