import { eq } from 'drizzle-orm';
import { reachedMinimum, type Moved } from './booking';
import type { App } from './context';
import { isRealEmail } from './no-email';
import { noticeKinds, type NoticeKind } from './notices';
import type { PushDevice, PushMessage } from './push';
import { session } from './schema';
import { sessionTime } from './time';

/** What sending needs, so tests don't have to build a whole app. */
export type Sender = Pick<App, 'club' | 'd1' | 'db' | 'email' | 'origin' | 'push'>;

export interface Notice extends PushMessage {
  kind: string;
  /** Whether people who haven't chosen get this kind by email. */
  emailed: boolean;
  /** The email can say more than a notification has room for. */
  email: { subject: string; text: string };
}

interface Person {
  id: string;
  name: string;
}

/** Sends a notice every way each person has chosen. One failure never stops the others. */
export async function send(app: Sender, memberIds: string[], notice: Notice) {
  const { kind, emailed, email, title, body, path } = notice;
  if (memberIds.length === 0) return;
  // One JSON parameter, because D1 allows only 100 bound parameters per statement.
  const people = JSON.stringify(memberIds);
  const [emails, devices] = await app.d1.batch([
    app.d1
      .prepare(
        `SELECT u.email FROM auth_user u LEFT JOIN notice_choice c ON c.member_id = u.id AND c.kind = ?2
         WHERE u.id IN (SELECT value FROM json_each(?1)) AND coalesce(c.email, ?3)
           AND ${isRealEmail('u.email')}`,
      )
      .bind(people, kind, emailed ? 1 : 0),
    app.d1
      .prepare(
        `SELECT d.endpoint, d.p256dh, d.auth FROM push_device d
         JOIN auth_session a ON a.id = d.auth_session_id AND a.expires_at > ?3
         LEFT JOIN notice_choice c ON c.member_id = a.user_id AND c.kind = ?2
         WHERE a.user_id IN (SELECT value FROM json_each(?1)) AND coalesce(c.push, 1)`,
      )
      .bind(people, kind, Date.now()),
  ]);
  const text = `${email.text}\n\nChoose which emails you get:\n${app.origin}/me#notifications`;

  async function push(device: PushDevice) {
    if ((await app.push?.send(device, { title, body, path })) !== 'gone') return;
    await app.d1.prepare(`DELETE FROM push_device WHERE endpoint = ?`).bind(device.endpoint).run();
  }

  const results = await Promise.allSettled([
    ...(emails!.results as { email: string }[]).map(person =>
      app.email.send({ to: person.email, subject: email.subject, text }),
    ),
    ...(devices!.results as PushDevice[]).map(push),
  ]);
  for (const result of results) if (result.status === 'rejected') console.error('Notice failed', result.reason);
}

const tell = (app: Sender, memberIds: string[], notice: Omit<Notice, 'emailed'> & { kind: NoticeKind }) =>
  send(app, memberIds, { ...notice, emailed: noticeKinds[notice.kind].email });

async function describe(app: Sender, sessionId: number) {
  const [row] = await app.db.select().from(session).where(eq(session.id, sessionId));
  if (!row) throw new Error(`No session ${sessionId}`);
  const { day, start } = sessionTime(row.startsAt, row.endsAt, app.club.timeZone);
  const path = `/sessions/${sessionId}`;
  return { ...row, day, start, when: `${day} at ${start}`, path, url: `${app.origin}${path}` };
}

async function owners(app: Sender) {
  const { results } = await app.d1.prepare(`SELECT id FROM member WHERE role = 'owner'`).all<{ id: string }>();
  return results.map(row => row.id);
}

export async function tellMoved(app: Sender, sessionId: number, { promoted, offered }: Moved) {
  if (promoted.length + offered.length === 0) return;
  const { title, when, path, url } = await describe(app, sessionId);
  await tell(app, promoted, {
    kind: 'promoted',
    title: `You’re in: ${title}`,
    body: `${when}. A spot opened up, so you’re off the waitlist.`,
    path,
    email: {
      subject: `You're in: ${title}, ${when}`,
      text: `A spot opened up at ${app.club.name}. You're off the waitlist for ${title} on ${when}.\n\nCan't make it? Cancel your spot here:\n${url}`,
    },
  });
  await tell(app, offered, {
    kind: 'offered',
    title: `Spot open: ${title}`,
    body: `${when}. Tap to see it. The first person to book gets it.`,
    path,
    email: {
      subject: `Spot open: ${title}, ${when}`,
      text: `A spot just opened up in ${title} at ${app.club.name} on ${when}. It starts soon, so the first person to book gets it:\n${url}`,
    },
  });
}

/** Staff gave someone a spot. */
export async function tellAdded(app: Sender, sessionId: number, memberId: string, by: Person) {
  // Nobody needs to hear what they did themselves.
  if (memberId === by.id) return;
  const { title, when, path, url } = await describe(app, sessionId);
  await tell(app, [memberId], {
    kind: 'added',
    title: `You’re in: ${title}`,
    body: `${when}. ${by.name} added you.`,
    path,
    email: {
      subject: `You're in: ${title}, ${when}`,
      text: `${by.name} added you to ${title} at ${app.club.name} on ${when}.\n\nCan't make it? Cancel your spot here:\n${url}`,
    },
  });
}

/** Staff took back a spot they gave someone, who may be `waiting` again. */
export async function tellTakenOff(
  app: Sender,
  sessionId: number,
  memberId: string,
  { by, waiting }: { by: Person; waiting: boolean },
) {
  if (memberId === by.id) return;
  const { title, when, path, url } = await describe(app, sessionId);
  await tell(app, [memberId], {
    kind: 'added',
    title: `No longer booked: ${title}`,
    body: `${when}. ${by.name} took you off.${waiting ? ' You’re back on the waitlist.' : ''} It doesn’t count against you.`,
    path,
    email: {
      subject: `No longer booked: ${title}, ${when}`,
      text: `${by.name} took you off ${title} at ${app.club.name} on ${when}.${waiting ? " You're back on the waitlist." : ''} It doesn't count against you.\n\nSee it here:\n${url}`,
    },
  });
}

export async function tellCancelled(app: Sender, sessionId: number, memberIds: string[]) {
  if (memberIds.length === 0) return;
  const { title, when, path, cancelReason } = await describe(app, sessionId);
  await tell(app, memberIds, {
    kind: 'cancelled',
    title: `Cancelled: ${title}`,
    body: cancelReason ? `${when}. Reason: ${cancelReason}` : when,
    path,
    email: {
      subject: `Cancelled: ${title}, ${when}`,
      text: `${title} at ${app.club.name} on ${when} has been cancelled.${cancelReason ? `\n\nReason: ${cancelReason}` : ''}\n\nSee the schedule:\n${app.origin}/schedule`,
    },
  });
}

export async function tellSeriesEnded(app: Sender, title: string, memberIds: string[]) {
  const { many } = app.club.words.session;
  await tell(app, memberIds, {
    kind: 'cancelled',
    title: `${title} has ended`,
    body: `It’s off the schedule, and its upcoming ${many} are cancelled.`,
    path: '/schedule',
    email: {
      subject: `${title} has ended`,
      text: `${title} is no longer on the schedule at ${app.club.name}. Its upcoming ${many} are cancelled.\n\nSee the schedule:\n${app.origin}/schedule`,
    },
  });
}

export async function tellMinimum(app: Sender, sessionId: number, hostId: string, minimum: number) {
  const { title, when, path, url } = await describe(app, sessionId);
  const people = `${minimum} ${minimum === 1 ? 'person' : 'people'}`;
  await tell(app, [hostId], {
    kind: 'minimum',
    title: `Enough people: ${title}`,
    body: `${when}. It has the ${people} it needs.`,
    path,
    email: {
      subject: `Enough people: ${title}, ${when}`,
      text: `${title} on ${when} has the ${people} it needs.\n\nSee who's coming:\n${url}`,
    },
  });
}

/** After someone gets a spot. The host hears about it only once. */
export async function tellIfEnough(app: Sender, sessionId: number, now: Date) {
  const reached = await reachedMinimum(app.d1, sessionId, now);
  if (reached) await tellMinimum(app, sessionId, reached.hostId, reached.minimum);
}

export async function tellReminder(app: Sender, sessionId: number, memberIds: string[]) {
  const { title, when, day, start, path, url } = await describe(app, sessionId);
  await tell(app, memberIds, {
    kind: 'reminder',
    title: `${title} at ${start}`,
    body: `${day}. Can’t make it? Tap to give up your spot.`,
    path,
    email: {
      subject: `Reminder: ${title}, ${when}`,
      text: `You're booked for ${title} at ${app.club.name} on ${when}.\n\nCan't make it? Cancel your spot here:\n${url}`,
    },
  });
}

/** Goes to the host, or to the owners when there isn't one. */
export async function tellFeedback(app: Sender, sessionId: number, from: Person, text: string) {
  const { title, when, hostId } = await describe(app, sessionId);
  await tell(app, hostId ? [hostId] : await owners(app), {
    kind: 'feedback',
    title: `Feedback on ${title}`,
    body: `${from.name}: ${text}`,
    path: '/manage/reports',
    email: {
      subject: `Feedback on ${title}, ${when}`,
      text: `${from.name} wrote about ${title} on ${when}:\n\n${text}\n\nSee all feedback:\n${app.origin}/manage/reports`,
    },
  });
}

export async function tellProblem(app: Sender, from: Person, text: string) {
  const others = (await owners(app)).filter(id => id !== from.id);
  await tell(app, others, {
    kind: 'problem',
    title: 'Problem reported',
    body: `${from.name}: ${text}`,
    path: '/manage/reports',
    email: {
      subject: `Problem reported at ${app.club.name}`,
      text: `${from.name} reported a problem:\n\n${text}\n\nMark it fixed here:\n${app.origin}/manage/reports`,
    },
  });
}

export async function tellFixed(app: Sender, memberId: string, text: string) {
  await tell(app, [memberId], {
    kind: 'fixed',
    title: 'The problem you reported is fixed',
    body: `Thanks for telling us! You wrote: ${text}`,
    path: '/report',
    email: {
      subject: `Fixed at ${app.club.name}. Thanks for telling us!`,
      text: `The problem you reported has been fixed. You wrote:\n\n${text}`,
    },
  });
}
