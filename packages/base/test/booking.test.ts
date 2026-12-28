import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { book, cancelBooking, setCapacity } from '../server/booking';
import { addMembers, addSession, NOW, statuses } from './helpers';

const db = env.DB;

describe('booking', () => {
  it('never overbooks when everyone books at once', async () => {
    const people = Array.from({ length: 30 }, (_, i) => `m${i}`);
    await addMembers(...people);
    const id = await addSession(12);
    const results = await Promise.all(people.map(p => book(db, id, p, NOW)));
    expect(results.filter(r => r.ok && r.status === 'booked')).toHaveLength(12);
    expect(results.filter(r => r.ok && r.status === 'waitlisted')).toHaveLength(18);
  });

  it('gives a freed spot to whoever has waited longest', async () => {
    await addMembers('a', 'b', 'c');
    const id = await addSession(1);
    for (const p of ['a', 'b', 'c']) await book(db, id, p, NOW);
    expect(await cancelBooking(db, id, 'a', NOW)).toEqual({
      cancelled: true,
      here: false,
      promoted: ['b'],
      offered: [],
    });
    expect(await statuses(id)).toEqual({ b: 'booked', c: 'waitlisted' });
  });

  it('promotes nobody when someone leaves the waitlist', async () => {
    await addMembers('a', 'b', 'c');
    const id = await addSession(1);
    for (const p of ['a', 'b', 'c']) await book(db, id, p, NOW);
    expect(await cancelBooking(db, id, 'b', NOW)).toEqual({ cancelled: true, here: false, promoted: [], offered: [] });
    expect(await statuses(id)).toEqual({ a: 'booked', c: 'waitlisted' });
  });

  it('puts someone who cancels and rebooks at the back', async () => {
    await addMembers('a', 'b');
    const id = await addSession(1);
    await book(db, id, 'a', NOW);
    await book(db, id, 'b', NOW);
    await cancelBooking(db, id, 'a', NOW);
    expect(await book(db, id, 'a', NOW)).toEqual({ ok: true, status: 'waitlisted' });
  });

  it('refuses double, late, cancelled, and unknown bookings', async () => {
    await addMembers('a');
    const id = await addSession(5);
    await book(db, id, 'a', NOW);
    expect(await book(db, id, 'a', NOW)).toEqual({ ok: false, reason: 'already-booked' });
    const started = await addSession(5, new Date(NOW.getTime() - 1));
    expect(await book(db, started, 'a', NOW)).toEqual({ ok: false, reason: 'started' });
    const off = await addSession(5);
    await db.prepare(`UPDATE session SET status = 'cancelled' WHERE id = ?`).bind(off).run();
    expect(await book(db, off, 'a', NOW)).toEqual({ ok: false, reason: 'cancelled' });
    expect(await book(db, 999_999, 'a', NOW)).toEqual({ ok: false, reason: 'not-found' });
  });

  it('keeps the host out of their own session, and off its waitlist', async () => {
    await addMembers('host', 'a');
    const id = await addSession(1, undefined, 'host');
    expect(await book(db, id, 'host', NOW)).toEqual({ ok: false, reason: 'hosting' });
    expect(await book(db, id, 'a', NOW)).toEqual({ ok: true, status: 'booked' });
    expect(await book(db, id, 'host', NOW)).toEqual({ ok: false, reason: 'hosting' });
    expect(await statuses(id)).toEqual({ a: 'booked' });
    const someoneElses = await addSession(1, undefined, 'a');
    expect(await book(db, someoneElses, 'host', NOW)).toEqual({ ok: true, status: 'booked' });
  });

  it('lets a host who already had a spot give it up', async () => {
    await addMembers('host');
    const id = await addSession(1);
    await book(db, id, 'host', NOW);
    await db.prepare(`UPDATE session SET host_id = 'host' WHERE id = ?`).bind(id).run();
    expect((await cancelBooking(db, id, 'host', NOW)).cancelled).toBe(true);
    expect(await book(db, id, 'host', NOW)).toEqual({ ok: false, reason: 'hosting' });
  });

  it('fills new spots when capacity grows, and removes nobody when it shrinks', async () => {
    await addMembers('a', 'b', 'c', 'd');
    const id = await addSession(1);
    for (const p of ['a', 'b', 'c', 'd']) await book(db, id, p, NOW);
    expect((await setCapacity(db, id, 3, NOW)).promoted.sort()).toEqual(['b', 'c']);
    expect((await setCapacity(db, id, 1, NOW)).promoted).toEqual([]);
    expect(await statuses(id)).toEqual({ a: 'booked', b: 'booked', c: 'booked', d: 'waitlisted' });
    // Still over capacity after one leaves, so the waitlist doesn't move.
    expect((await cancelBooking(db, id, 'a', NOW)).promoted).toEqual([]);
  });
});
