import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { packTerms, weeksBetween } from '../server/allowance';
import { addWalkIn, checkIn } from '../server/attendance';
import { beforeCancelling, book, cancelBooking } from '../server/booking';
import { changePack, givePack, packsOf, packTypes, removePack } from '../server/packs';
import { addMembers, NOW, statuses } from './helpers';

const db = env.DB;
const DAY = 86_400_000;
const booked = { ok: true, status: 'booked' };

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

/** 0 for packs only. */
const limit = (id: string, weeklyLimit: number | null) =>
  db.prepare(`UPDATE member SET weekly_limit = ?2 WHERE id = ?1`).bind(id, weeklyLimit).run();

async function give(member: string, uses: number, endsOn: string | null = null) {
  return (await db
    .prepare(
      `INSERT INTO pack (member_id, name, kind, uses, ends_on, created_at)
       VALUES (?1, CAST(?2 AS INTEGER) || '-pack', 'session', ?2, ?3, 0) RETURNING id`,
    )
    .bind(member, uses, endsOn)
    .first<number>('id'))!;
}

const left = async (member = 'a') => (await packsOf(db, member, NOW)).map(pack => pack.left);

beforeEach(async () => {
  await addMembers('a', 'b');
  await limit('a', 0);
});

describe('someone with only packs', () => {
  it('books until theirs is used up', async () => {
    const [first, second, third] = [await on(1), await on(2), await on(3)];
    expect(await book(db, first, 'a', NOW)).toEqual({ ok: false, reason: 'no-pack' });
    await give('a', 2);
    expect(await book(db, first, 'a', NOW)).toEqual(booked);
    expect(await book(db, second, 'a', NOW)).toEqual(booked);
    expect(await book(db, third, 'a', NOW)).toEqual({ ok: false, reason: 'no-pack' });
    expect(await left()).toEqual([0]);
    // Theirs is nobody else's.
    await limit('b', 0);
    expect(await book(db, first, 'b', NOW)).toEqual({ ok: false, reason: 'no-pack' });
  });

  it('never gets more than the pack has, even when everything is booked at once', async () => {
    await give('a', 2);
    const ids = [await on(1), await on(2), await on(3), await on(4)];
    const answers = await Promise.all(ids.map(id => book(db, id, 'a', NOW)));
    expect(answers.filter(({ ok }) => ok)).toHaveLength(2);
    expect(await left()).toEqual([0]);
  });

  it('gets it back by cancelling in time, or when the club cancels, but not after the cutoff', async () => {
    await give('a', 3);
    const [soon, later, last] = [await on(0.5), await on(2), await on(3)];
    for (const id of [soon, later, last]) await book(db, id, 'a', NOW);
    expect(await left()).toEqual([0]);
    expect(await beforeCancelling(db, later, 'a', NOW)).toBe(null);
    await cancelBooking(db, later, 'a', NOW);
    expect(await left()).toEqual([1]);
    await db.prepare(`UPDATE session SET status = 'cancelled' WHERE id = ?`).bind(last).run();
    expect(await left()).toEqual([2]);
    const past = new Date(NOW.getTime() + 15 * 60_000);
    expect(await beforeCancelling(db, soon, 'a', NOW)).toBe(null);
    expect(await beforeCancelling(db, soon, 'a', past)).toEqual({ waiting: false, counts: true });
    await cancelBooking(db, soon, 'a', past);
    expect(await left()).toEqual([2]);
    // Coming back to it takes nothing more, even with nothing else left.
    await changePack(db, (await packsOf(db, 'a', NOW))[0]!.id, 1, null, NOW);
    expect(await left()).toEqual([0]);
    expect(await book(db, soon, 'a', NOW)).toEqual(booked);
    expect(await left()).toEqual([0]);
  });

  it('uses the pack that ends first, and none after its last day', async () => {
    const [forever, june, tuesday] = [
      await give('a', 5),
      await give('a', 5, '2026-06-30'),
      await give('a', 5, '2026-06-02'),
    ];
    for (const day of [1, 2, 40]) expect(await book(db, await on(day), 'a', NOW)).toEqual(booked);
    const used = Object.fromEntries((await packsOf(db, 'a', NOW)).map(pack => [pack.id, pack.used]));
    expect(used).toEqual({ [tuesday]: 1, [june]: 1, [forever]: 1 });
  });

  it('pays for a place on the waitlist only once it turns into a spot', async () => {
    await give('a', 1);
    const [full, other] = [await on(2, 1), await on(3)];
    for (const id of ['b', 'a']) await book(db, full, id, NOW);
    expect(await left()).toEqual([1]);
    expect((await cancelBooking(db, full, 'b', NOW)).promoted).toEqual(['a']);
    expect(await left()).toEqual([0]);
    // On the waitlist with nothing left, they're passed over.
    await cancelBooking(db, full, 'a', NOW);
    for (const id of ['b', 'a']) await book(db, full, id, NOW);
    await book(db, other, 'a', NOW);
    expect((await cancelBooking(db, full, 'b', NOW)).promoted).toEqual([]);
    expect(await statuses(full)).toEqual({ a: 'waitlisted' });
  });

  it('pays when they come without booking, and gets it back if that was a mistake', async () => {
    const id = await on(0);
    expect(await addWalkIn(db, id, 'a', NOW)).toMatchObject({ over: 'no-pack', pack: null });
    await checkIn(db, id, 'a', false, NOW);
    await give('a', 1);
    expect(await addWalkIn(db, id, 'a', NOW)).toMatchObject({ over: null, pack: '1-pack' });
    expect(await left()).toEqual([0]);
    await checkIn(db, id, 'a', false, NOW);
    expect(await left()).toEqual([1]);
  });
});

describe('someone with a membership', () => {
  it('uses their week first, then a pack, which doesn’t count toward the week', async () => {
    await limit('a', 1);
    await give('a', 1);
    const [tue, wed, thu, fri] = [await on(1.5), await on(2), await on(3), await on(4)];
    expect(await book(db, tue, 'a', NOW)).toEqual(booked);
    expect(await left()).toEqual([1]);
    expect(await book(db, wed, 'a', NOW)).toEqual(booked);
    expect(await left()).toEqual([0]);
    expect(await book(db, thu, 'a', NOW)).toEqual({ ok: false, reason: 'week-used' });
    const week = async () =>
      (await weeksBetween(db, { id: 'a', weeklyLimit: 1, weekStart: 1 }, '2026-06-01', '2026-06-07'))[0]!.used;
    expect(await week()).toBe(1);
    await cancelBooking(db, tue, 'a', NOW);
    expect(await week()).toBe(0);
    expect(await book(db, fri, 'a', NOW)).toEqual(booked);
    expect(await left()).toEqual([0]);
  });

  it('uses a pack after the day they’re paid through, and never without a limit', async () => {
    await limit('a', null);
    await give('a', 5);
    await book(db, await on(1), 'a', NOW);
    expect(await left()).toEqual([5]);
    await db.prepare(`UPDATE member SET paid_through = '2026-06-03' WHERE id = 'a'`).run();
    expect(await book(db, await on(3), 'a', NOW)).toEqual(booked);
    expect(await left()).toEqual([4]);
  });

  it('is told what applies to a session', () => {
    const terms = (weeklyLimit: number | null, uses: number, more: object = {}) =>
      packTerms({ weeklyLimit, paidThrough: '2026-06-03' }, [{ left: uses, endsOn: '2026-06-10' }], {
        localDate: '2026-06-05',
        mine: null,
        counted: 0,
        packId: null,
        ...more,
      });
    expect(terms(3, 1)).toEqual({ fromPack: true, usesPack: true, hasPack: true, barred: null });
    expect(terms(3, 0)).toEqual({ fromPack: false, usesPack: false, hasPack: false, barred: 'unpaid' });
    expect(terms(0, 0)).toEqual({ fromPack: false, usesPack: false, hasPack: false, barred: 'no-pack' });
    expect(terms(0, 1, { localDate: '2026-06-11' })).toMatchObject({ barred: 'no-pack' });
    expect(terms(3, 1, { localDate: '2026-06-02' })).toEqual({
      fromPack: false,
      usesPack: false,
      hasPack: true,
      barred: null,
    });
    // One they already have doesn't change.
    expect(terms(0, 1, { mine: 'booked' })).toMatchObject({ fromPack: false });
    expect(terms(3, 0, { mine: 'booked', packId: 1 })).toMatchObject({ fromPack: true });
    expect(terms(0, 0, { counted: 1, packId: 1 })).toMatchObject({ barred: null });
    // Coming back is free if the pack already paid, but not if their week did.
    expect(terms(0, 1, { counted: 1, packId: 1 })).toMatchObject({ usesPack: false });
    expect(terms(0, 1, { counted: 1 })).toMatchObject({ usesPack: true });
  });
});

describe('what a club offers', () => {
  it('is copied into what it gives, which can only be taken back unused', async () => {
    await db.prepare(`INSERT INTO pack_type (name, kind, uses, days) VALUES ('Ten', 'session', 10, 90)`).run();
    // From a module that was taken out.
    await db.prepare(`INSERT INTO pack_type (name, kind, uses) VALUES ('Old', 'gone', 10)`).run();
    const [type, ...others] = await packTypes(db);
    expect(others).toEqual([]);
    expect(await givePack(db, type!.id, 'a', '2026-08-30', NOW)).toBe(true);
    expect(await givePack(db, type!.id, 'nobody', null, NOW)).toBe(false);
    await db.prepare(`DELETE FROM pack_type`).run();
    expect(await givePack(db, type!.id, 'a', null, NOW)).toBe(false);
    const [pack] = await packsOf(db, null, NOW);
    expect(pack).toMatchObject({ memberId: 'a', name: 'Ten', uses: 10, left: 10, endsOn: '2026-08-30' });

    const id = await on(2);
    await book(db, id, 'a', NOW);
    expect(await removePack(db, pack!.id, NOW)).toBe(false);
    // Nor made smaller than what was used.
    const other = await on(3);
    await book(db, other, 'a', NOW);
    expect(await changePack(db, pack!.id, 1, null, NOW)).toBe(false);
    expect(await changePack(db, pack!.id, 2, null, NOW)).toBe(true);
    await cancelBooking(db, id, 'a', NOW);
    await cancelBooking(db, other, 'a', NOW);
    expect(await removePack(db, pack!.id, NOW)).toBe(true);
    expect(await packsOf(db, 'a', NOW)).toEqual([]);
  });
});
