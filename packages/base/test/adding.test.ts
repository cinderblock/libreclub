import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { addWalkIn, checkIn } from '../server/attendance';
import { addAhead, beforeCancelling, book, cancelBooking, putBack, takeOff } from '../server/booking';
import { realEmail } from '../server/no-email';
import { addVisitor, giveEmail, removeVisitor, visitorSchema } from '../server/visitors';
import { addMembers, addSession, NOW, statuses } from './helpers';

const db = env.DB;
const HOUR = 3_600_000;
const hours = (n: number) => new Date(NOW.getTime() + n * HOUR);
let id: number;

/** Two days away, with one spot, which `a` has. `b` is waiting for it. */
beforeEach(async () => {
  await addMembers('a', 'b', 'c');
  id = await addSession(1, hours(48));
  await book(db, id, 'a', NOW);
  await book(db, id, 'b', NOW);
});

const one = (sql: string, ...values: unknown[]) =>
  db
    .prepare(sql)
    .bind(...values)
    .first<Record<string, unknown>>();

describe('adding someone ahead', () => {
  it('works past the last spot, and can be taken back', async () => {
    expect(await addAhead(db, id, 'c', NOW)).toEqual({ id: 'c', name: 'c', over: null, pack: null });
    expect(await addAhead(db, id, 'c', NOW)).toBe(null);
    expect(await statuses(id)).toEqual({ a: 'booked', b: 'waitlisted', c: 'booked' });
    // It was over full, so nobody moves up.
    expect(await takeOff(db, id, 'c', NOW)).toEqual({ done: true, waiting: false, promoted: [], offered: [] });
    expect(await statuses(id)).toEqual({ a: 'booked', b: 'waitlisted' });
  });

  it('takes someone off the waitlist, and puts them back', async () => {
    expect(await addAhead(db, id, 'b', NOW)).toMatchObject({ id: 'b' });
    expect(await statuses(id)).toEqual({ a: 'booked', b: 'booked' });
    expect(await takeOff(db, id, 'b', NOW)).toMatchObject({ done: true, waiting: true, promoted: [] });
    expect(await statuses(id)).toEqual({ a: 'booked', b: 'waitlisted' });
  });

  it('gives the spot to the next person when it’s taken back', async () => {
    await addAhead(db, id, 'c', NOW);
    await cancelBooking(db, id, 'a', NOW);
    expect(await statuses(id)).toEqual({ b: 'waitlisted', c: 'booked' });
    expect(await takeOff(db, id, 'c', NOW)).toMatchObject({ done: true, promoted: ['b'] });
    expect(await statuses(id)).toEqual({ b: 'booked' });
  });

  it('is only for people who aren’t hosting, before it starts, while it’s on', async () => {
    await addMembers('host');
    await db.prepare(`UPDATE session SET host_id = 'host' WHERE id = ?`).bind(id).run();
    expect(await addAhead(db, id, 'host', NOW)).toBe(null);
    expect(await addAhead(db, id, 'nobody', NOW)).toBe(null);
    expect(await addAhead(db, id, 'c', hours(48))).toBe(null);
    expect(await addAhead(db, id, 'b', hours(48))).toBe(null);
    await db.prepare(`UPDATE session SET status = 'cancelled' WHERE id = ?`).bind(id).run();
    expect(await addAhead(db, id, 'c', NOW)).toBe(null);
    expect(await addAhead(db, id, 'b', NOW)).toBe(null);
  });

  it('takes off only people with a spot, before the start, who aren’t there yet', async () => {
    expect(await takeOff(db, id, 'b', NOW)).toMatchObject({ done: false });
    await addAhead(db, id, 'c', NOW);
    expect(await takeOff(db, id, 'c', hours(48))).toMatchObject({ done: false });
    await checkIn(db, id, 'c', true, hours(47.8));
    expect(await takeOff(db, id, 'c', hours(47.9))).toMatchObject({ done: false });
    expect(await statuses(id)).toMatchObject({ a: 'booked', c: 'booked' });
  });

  it('counts toward their week, and says when they’re over it', async () => {
    await db.prepare(`UPDATE member SET weekly_limit = 1 WHERE id = 'c'`).run();
    const other = await addSession(5, hours(60));
    expect(await addAhead(db, id, 'c', NOW)).toMatchObject({ over: null });
    expect(await book(db, other, 'c', NOW)).toEqual({ ok: false, reason: 'week-used' });
    expect(await addAhead(db, other, 'c', NOW)).toMatchObject({ over: 'week-used' });
  });

  it('never costs someone who cancels, if it was already too late when they were added', async () => {
    await db.prepare(`UPDATE member SET weekly_limit = 3 WHERE id IN ('b', 'c')`).run();
    await addAhead(db, id, 'c', hours(40));
    expect(await beforeCancelling(db, id, 'c', hours(45))).toBe(null);
    await cancelBooking(db, id, 'c', hours(45));
    expect(await one(`SELECT counts FROM booking WHERE member_id = 'c'`)).toEqual({ counts: 0 });
    // The usual rules apply to someone added in time.
    await addAhead(db, id, 'b', NOW);
    await cancelBooking(db, id, 'b', hours(45));
    expect(await one(`SELECT counts FROM booking WHERE member_id = 'b'`)).toEqual({ counts: 1 });
  });
});

describe('taking off someone who booked', () => {
  it('gives their spot away, and can be undone when it’s full again', async () => {
    expect(await takeOff(db, id, 'a', NOW)).toMatchObject({ done: true, waiting: false, promoted: ['b'] });
    expect(await statuses(id)).toEqual({ b: 'booked' });
    expect(await putBack(db, id, 'a', NOW)).toBe(true);
    expect(await statuses(id)).toEqual({ a: 'booked', b: 'booked' });
    expect(await putBack(db, id, 'a', NOW)).toBe(false);
  });

  it('never counts against them, and gives back what it cost', async () => {
    await db.prepare(`UPDATE member SET weekly_limit = 1 WHERE id = 'a'`).run();
    const other = await addSession(5, hours(60));
    await takeOff(db, id, 'a', hours(47));
    expect(await one(`SELECT counts, gave_up_spot FROM booking WHERE member_id = 'a'`)).toEqual({
      counts: 0,
      gave_up_spot: 0,
    });
    expect(await book(db, other, 'a', hours(47))).toMatchObject({ ok: true });
    // Nobody asked them, and it's past the cutoff.
    expect(await putBack(db, id, 'a', hours(47))).toBe(true);
    expect(await one(`SELECT free_cancel FROM booking WHERE member_id = 'a' AND session_id = ?`, id)).toEqual({
      free_cancel: 1,
    });
  });

  it('can’t be undone once it starts, or once they’ve done something themselves', async () => {
    await takeOff(db, id, 'a', NOW);
    expect(await putBack(db, id, 'a', hours(48))).toBe(false);
    await book(db, id, 'a', NOW);
    expect(await putBack(db, id, 'a', NOW)).toBe(false);
    await cancelBooking(db, id, 'a', NOW);
    expect(await putBack(db, id, 'a', NOW)).toBe(false);
    // Nor for someone who left by themselves.
    await cancelBooking(db, id, 'b', NOW);
    expect(await putBack(db, id, 'b', NOW)).toBe(false);
  });
});

describe('visitors', () => {
  it('need only a name, and can be added now or ahead', async () => {
    const sam = await addVisitor(db, id, { name: 'Sam', email: null });
    expect(sam!.known).toBe(false);
    // Nobody expects a visitor to have a pack.
    expect(await addAhead(db, id, sam!.id, NOW)).toEqual({ id: sam!.id, name: 'Sam', over: null, pack: null });
    const kim = await addVisitor(db, id, { name: 'Kim', email: null });
    expect(await addWalkIn(db, id, kim!.id, hours(48))).toMatchObject({ name: 'Kim', over: null });
    const { email } = (await one(`SELECT email FROM auth_user WHERE id = ?`, sam!.id)) as { email: string };
    expect(realEmail(email)).toBe(null);
  });

  it('can’t book by themselves', async () => {
    const sam = await addVisitor(db, id, { name: 'Sam', email: 'sam@example.com' });
    const open = await addSession(5, hours(60));
    expect(await book(db, open, sam!.id, NOW)).toEqual({ ok: false, reason: 'no-pack' });
  });

  it('are whoever has that email address already', async () => {
    expect(await addVisitor(db, id, { name: 'Someone', email: 'c@example.com' })).toEqual({ id: 'c', known: true });
    expect(await one(`SELECT u.name, m.visitor FROM member m JOIN auth_user u USING (id) WHERE id = 'c'`)).toEqual({
      name: 'c',
      visitor: 0,
    });
  });

  it('aren’t saved for a session that isn’t on', async () => {
    await db.prepare(`UPDATE session SET status = 'cancelled' WHERE id = ?`).bind(id).run();
    expect(await addVisitor(db, id, { name: 'Sam', email: null })).toBe(null);
    expect(await one(`SELECT count(*) AS n FROM auth_user`)).toEqual({ n: 3 });
    expect(await one(`SELECT count(*) AS n FROM member`)).toEqual({ n: 3 });
  });

  it('can get an email address later, once, if it’s free', async () => {
    const sam = await addVisitor(db, id, { name: 'Sam', email: null });
    expect(await giveEmail(db, sam!.id, 'a@example.com')).toBe(false);
    expect(await giveEmail(db, sam!.id, 'sam@example.com')).toBe(true);
    expect(await giveEmail(db, sam!.id, 'other@example.com')).toBe(false);
    expect(await giveEmail(db, 'a', 'other@example.com')).toBe(false);
  });

  it('can be removed when nothing is coming up, which erases who they were', async () => {
    const sam = (await addVisitor(db, id, { name: 'Sam', email: 'sam@example.com' }))!.id;
    await addAhead(db, id, sam, NOW);
    expect(await removeVisitor(db, sam, NOW)).toBe(false);
    expect(await removeVisitor(db, 'c', NOW)).toBe(false);
    expect(await one(`SELECT name FROM auth_user WHERE id = ?`, sam)).toEqual({ name: 'Sam' });
    await db
      .prepare(`INSERT INTO auth_session (id, token, user_id, expires_at) VALUES ('s', 's', ?, 1)`)
      .bind(sam)
      .run();
    const over = hours(50);
    expect(await removeVisitor(db, sam, over)).toBe(true);
    expect(await removeVisitor(db, sam, over)).toBe(false);
    const { name, email } = (await one(`SELECT name, email FROM auth_user WHERE id = ?`, sam)) as {
      name: string;
      email: string;
    };
    expect(name).toBe('Former visitor');
    expect(realEmail(email)).toBe(null);
    expect(await one(`SELECT count(*) AS n FROM auth_session`)).toEqual({ n: 0 });
    // They still count as having been there, and the address is free.
    expect(await statuses(id)).toMatchObject({ [sam]: 'booked' });
    expect(await addVisitor(db, id, { name: 'Sam', email: 'sam@example.com' })).toMatchObject({ known: false });
  });

  it('are read from a form where the email address can be empty', () => {
    expect(visitorSchema.parse({ name: ' Sam ', email: ' ' })).toEqual({ name: 'Sam', email: null });
    expect(visitorSchema.parse({ name: 'Sam', email: 'Sam@Example.com ' }).email).toBe('sam@example.com');
    expect(visitorSchema.safeParse({ name: 'Sam', email: 'sam' }).error!.issues[0]!.message).toBe(
      'Enter a valid email address.',
    );
    expect(visitorSchema.safeParse({ name: ' ', email: '' }).error!.issues[0]!.message).toBe('Enter a name.');
  });
});
