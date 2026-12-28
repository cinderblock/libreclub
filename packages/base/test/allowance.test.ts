import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { timeLeft } from '../app/words';
import { cancelTerms, weekOf, weeksBetween } from '../server/allowance';
import { beforeCancelling, book, cancelBooking } from '../server/booking';
import { addMembers, NOW, statuses } from './helpers';

const db = env.DB;
const DAY = 86_400_000;
/** Too long after booking at NOW to take it back for free. */
const LATER = new Date(NOW.getTime() + 15 * 60_000);

/** A session at noon UTC, `days` after NOW, which is Monday 2026-06-01. */
async function on(days: number, capacity = 10) {
  const starts = NOW.getTime() + days * DAY;
  return (await db
    .prepare(
      `INSERT INTO session (title, capacity, local_date, starts_at, ends_at)
       VALUES ('Test', ?1, date(?2 / 1000, 'unixepoch'), ?2, ?2 + 3600000) RETURNING id`,
    )
    .bind(capacity, starts)
    .first<number>('id'))!;
}

const limit = (id: string, weeklyLimit: number | null, weekStart = 1) =>
  db
    .prepare(`UPDATE member SET weekly_limit = ?2, week_start = ?3 WHERE id = ?1`)
    .bind(id, weeklyLimit, weekStart)
    .run();

const used = async (weeklyLimit: number, weekStart = 1) =>
  (await weeksBetween(db, { id: 'a', weeklyLimit, weekStart }, '2026-06-01', '2026-06-10')).map(week => week.used);

describe('weeks', () => {
  it.each([
    // 2026-06-03 is a Wednesday.
    [1, '2026-06-01', '2026-06-07'],
    [3, '2026-06-03', '2026-06-09'],
    [4, '2026-05-28', '2026-06-03'],
    [7, '2026-05-31', '2026-06-06'],
  ])('starting on day %i', (start, first, last) => {
    expect(weekOf('2026-06-03', start)).toEqual({ first, last });
  });

  it('are counted the same way by the page and by the booking rules, whatever day they start on', async () => {
    await addMembers('a');
    const ids: number[] = [];
    for (let day = 1; day <= 14; day++) ids.push(await on(day));
    for (let start = 1; start <= 7; start++) {
      await db.prepare(`DELETE FROM booking`).run();
      await limit('a', 2, start);
      for (const id of ids) await book(db, id, 'a', NOW);
      const weeks = await weeksBetween(db, { id: 'a', weeklyLimit: 2, weekStart: start }, '2026-06-02', '2026-06-15');
      const { results } = await db
        .prepare(`SELECT s.local_date AS date FROM booking b JOIN session s ON s.id = b.session_id ORDER BY 1`)
        .all<{ date: string }>();
      for (const week of weeks) {
        const inside = results.filter(({ date }) => date >= week.first && date <= week.last).length;
        const open = ids.filter((_, i) => {
          const date = new Date(NOW.getTime() + (i + 1) * DAY).toISOString().slice(0, 10);
          return date >= week.first && date <= week.last;
        }).length;
        expect(week.used).toBe(inside);
        expect(inside).toBe(Math.min(2, open));
      }
    }
  });
});

describe('a weekly limit', () => {
  it('stops at the limit, starts again the next week, and never counts anyone else', async () => {
    await addMembers('a', 'b');
    await limit('a', 2);
    const [tue, wed, thu, nextMonday] = [await on(1), await on(2), await on(3), await on(7)];
    expect(await book(db, tue, 'a', NOW)).toEqual({ ok: true, status: 'booked' });
    expect(await book(db, wed, 'a', NOW)).toEqual({ ok: true, status: 'booked' });
    expect(await book(db, thu, 'a', NOW)).toEqual({ ok: false, reason: 'week-used' });
    expect(await book(db, tue, 'a', NOW)).toEqual({ ok: false, reason: 'already-booked' });
    expect(await book(db, nextMonday, 'a', NOW)).toEqual({ ok: true, status: 'booked' });
    for (const id of [tue, wed, thu]) expect((await book(db, id, 'b', NOW)).ok).toBe(true);
    expect(await used(2)).toEqual([2, 1]);
  });

  it('holds when everything is booked at once', async () => {
    await addMembers('a');
    await limit('a', 2);
    const ids = [await on(1), await on(2), await on(3), await on(4), await on(5)];
    const results = await Promise.all(ids.map(id => book(db, id, 'a', NOW)));
    expect(results.filter(result => result.ok)).toHaveLength(2);
  });

  it('gives a session back when it’s cancelled in time, or by the club', async () => {
    await addMembers('a');
    await limit('a', 1);
    const [first, second, third] = [await on(2), await on(3), await on(4)];
    await book(db, first, 'a', NOW);
    await cancelBooking(db, first, 'a', NOW);
    expect(await book(db, second, 'a', NOW)).toEqual({ ok: true, status: 'booked' });
    await db.prepare(`UPDATE session SET status = 'cancelled' WHERE id = ?`).bind(second).run();
    expect(await book(db, third, 'a', NOW)).toEqual({ ok: true, status: 'booked' });
  });

  it('keeps counting a session cancelled after the cutoff, but only once', async () => {
    await addMembers('a');
    await limit('a', 2);
    const [soon, later, last] = [await on(0.5), await on(2), await on(3)];
    await book(db, soon, 'a', NOW);
    expect(await beforeCancelling(db, soon, 'a', LATER)).toEqual({ waiting: false, counts: true });
    await cancelBooking(db, soon, 'a', LATER);
    expect(await used(2)).toEqual([1, 0]);
    // Coming back to it takes nothing more, and there's nothing more to lose.
    expect((await book(db, soon, 'a', LATER)).ok).toBe(true);
    expect(await used(2)).toEqual([1, 0]);
    expect(await beforeCancelling(db, soon, 'a', LATER)).toBe(null);
    // Nor to win back, by cancelling right after coming back.
    await cancelBooking(db, soon, 'a', LATER);
    expect(await used(2)).toEqual([1, 0]);
    await book(db, later, 'a', NOW);
    expect(await book(db, last, 'a', NOW)).toEqual({ ok: false, reason: 'week-used' });
  });

  it('gives a session back for a few minutes after booking it, even past the cutoff', async () => {
    await addMembers('holder', 'a');
    await limit('a', 1);
    const almost = new Date(LATER.getTime() - 1);
    const soon = await on(0.5, 1);
    await book(db, soon, 'a', NOW);
    expect(await beforeCancelling(db, soon, 'a', almost)).toBe(null);
    await cancelBooking(db, soon, 'a', almost);
    expect(await used(1)).toEqual([0, 0]);
    // Someone who waited has as long from when they take the spot, not from when they joined the line.
    await book(db, soon, 'holder', NOW);
    await book(db, soon, 'a', NOW);
    await db.prepare(`UPDATE session SET capacity = 2`).run();
    await book(db, soon, 'a', LATER);
    expect(await used(1)).toEqual([1, 0]);
    expect(await beforeCancelling(db, soon, 'a', new Date(almost.getTime() + 15 * 60_000))).toBe(null);
    expect(await beforeCancelling(db, soon, 'a', new Date(LATER.getTime() + 15 * 60_000))).toMatchObject({
      counts: true,
    });
  });

  it('stops at the day a member is paid through, on the waitlist too', async () => {
    await addMembers('a', 'b', 'c');
    const paid = (id: string, date: string | null) =>
      db.prepare(`UPDATE member SET paid_through = ?2 WHERE id = ?1`).bind(id, date).run();
    await paid('a', '2026-06-03');
    const [last, after] = [await on(2, 1), await on(3, 1)];
    expect(await book(db, last, 'a', NOW)).toEqual({ ok: true, status: 'booked' });
    expect(await book(db, after, 'a', NOW)).toEqual({ ok: false, reason: 'unpaid' });
    // They were waiting before the date was set, so the spot goes to the next person.
    for (const id of ['c', 'a', 'b']) {
      await paid(id, null);
      await book(db, after, id, NOW);
    }
    await paid('a', '2026-06-03');
    await cancelBooking(db, after, 'c', NOW);
    expect(await statuses(after)).toEqual({ a: 'waitlisted', b: 'booked' });
    // Nothing they already have is taken away.
    await paid('a', '2026-06-01');
    expect(await statuses(last)).toEqual({ a: 'booked' });
  });

  it('uses the club’s own cutoff', async () => {
    await addMembers('a');
    await limit('a', 1);
    await db
      .prepare(
        `INSERT INTO club_settings (id, name, color, words, cancel_hours) VALUES (1, 'Club', '#000000', '{}', 48)`,
      )
      .run();
    const id = await on(1.5);
    await book(db, id, 'a', NOW);
    expect(await beforeCancelling(db, id, 'a', LATER)).toEqual({ waiting: false, counts: true });
    await db.prepare(`UPDATE club_settings SET cancel_hours = 0`).run();
    expect(await beforeCancelling(db, id, 'a', LATER)).toBe(null);
  });

  it('warns nobody without a limit', async () => {
    await addMembers('a');
    const id = await on(0.5);
    await book(db, id, 'a', NOW);
    expect(await beforeCancelling(db, id, 'a', LATER)).toBe(null);
    await cancelBooking(db, id, 'a', LATER);
    expect(await db.prepare(`SELECT counts FROM booking`).first('counts')).toBe(0);
  });

  it('counts waiting only once it turns into a spot, and passes over anyone who has used up their week', async () => {
    await addMembers('holder', 'a', 'b');
    await limit('a', 1);
    const [full, other] = [await on(3, 1), await on(4)];
    for (const id of ['holder', 'a', 'b']) await book(db, full, id, NOW);
    expect(await used(1)).toEqual([0, 0]);
    expect(await book(db, other, 'a', NOW)).toEqual({ ok: true, status: 'booked' });
    expect((await cancelBooking(db, full, 'holder', NOW)).promoted).toEqual(['b']);
    expect(await statuses(full)).toEqual({ a: 'waitlisted', b: 'booked' });
  });

  it('lets someone moved up after the cutoff change their mind', async () => {
    await addMembers('holder', 'a');
    await limit('a', 1);
    const id = await on(0.5, 1);
    for (const each of ['holder', 'a']) await book(db, id, each, NOW);
    expect((await cancelBooking(db, id, 'holder', NOW)).promoted).toEqual(['a']);
    expect(await used(1)).toEqual([1, 0]);
    expect(await beforeCancelling(db, id, 'a', LATER)).toBe(null);
    await cancelBooking(db, id, 'a', LATER);
    expect(await used(1)).toEqual([0, 0]);
  });
});

describe('the time left', () => {
  it.each([
    [0, 'Under 1 min'],
    [15, '15 min'],
    [60, '1 h'],
    [1439, '23 h 59 min'],
  ])('at %i minutes', (minutes, text) => {
    expect(timeLeft(minutes).replaceAll('\u00a0', ' ')).toBe(text);
  });
});

describe('the cutoff people see', () => {
  const terms = (
    cancelHours: number,
    now: string,
    freeCancel = 0,
    weeklyLimit: number | null = 3,
    fromPack = false,
    spot: { mine: string | null; takenAt: number | null; counted: number } = { mine: 'booked', takenAt: 0, counted: 0 },
  ) =>
    cancelTerms(
      { id: 'a', weeklyLimit, weekStart: 1 },
      { cancelHours, timeZone: 'America/Los_Angeles' },
      { localDate: '2026-06-05', startsAt: Date.parse('2026-06-05T13:00:00Z'), freeCancel, fromPack, ...spot },
      Date.parse(now),
    );

  it('is in the club’s time zone, and passes on the minute', () => {
    expect(terms(24, '2026-06-04T12:59:59Z')).toEqual({
      week: '2026-06-01',
      cancelBy: 'Thu, Jun 4, 6:00 AM',
      msLeft: 1000,
      late: false,
      brief: false,
    });
    expect(terms(24, '2026-06-04T13:00:00Z').late).toBe(true);
  });

  it('is for packs too, which have no week', () => {
    const [before, after] = ['2026-06-04T12:59:59Z', '2026-06-04T13:00:00Z'];
    expect(terms(24, before, 0, null, true)).toMatchObject({
      week: null,
      cancelBy: 'Thu, Jun 4, 6:00 AM',
      late: false,
    });
    expect(terms(24, after, 0, 3, true)).toMatchObject({ week: null, late: true });
    expect(terms(24, after, 0, null)).toMatchObject({ week: null, cancelBy: null, late: false });
  });

  it('is a few minutes after booking when that’s later, but never after the start', () => {
    const booked = (takenAt: string, now: string, counted = 0) =>
      terms(24, now, 0, 3, false, { mine: 'booked', takenAt: Date.parse(takenAt), counted });
    const at = '2026-06-05T09:00:00Z';
    expect(booked(at, at)).toMatchObject({
      cancelBy: 'Fri, Jun 5, 2:15 AM',
      msLeft: 900_000,
      late: false,
      brief: true,
    });
    expect(booked(at, '2026-06-05T09:15:00Z').late).toBe(true);
    expect(booked('2026-06-05T12:55:00Z', '2026-06-05T12:55:00Z').cancelBy).toBe('Fri, Jun 5, 6:00 AM');
    // Coming back after cancelling late.
    expect(booked(at, at, 1).late).toBe(true);
    const none = { mine: null, takenAt: null, counted: 0 };
    expect(terms(24, at, 0, 3, false, none)).toMatchObject({ cancelBy: null, late: false, brief: true });
  });

  it('is left out when cancelling is free until the start', () => {
    expect(terms(0, '2026-06-05T12:59:00Z')).toMatchObject({ cancelBy: null, late: false });
    expect(terms(24, '2026-06-05T12:59:00Z', 1)).toMatchObject({ cancelBy: null, late: false });
  });
});
