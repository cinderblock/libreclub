import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { addWalkIn, checkIn, keptTrack, setNobodyCame } from '../server/attendance';
import { beforeCancelling, book, cancelBooking } from '../server/booking';
import { insights } from '../server/insights';
import { addMembers, addSession, NOW, statuses } from './helpers';

const db = env.DB;
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
let id: number;

const tracked = () =>
  db
    .prepare(`SELECT ${keptTrack('s')} AS kept FROM session s WHERE s.id = ?`)
    .bind(id)
    .first('kept');

/** It starts an hour from NOW, with room for two of the three. */
beforeEach(async () => {
  await addMembers('a', 'b', 'waiting');
  id = await addSession(2, minutes(60));
  for (const member of ['a', 'b', 'waiting']) await book(db, id, member, NOW);
});

describe('check-in', () => {
  it('opens half an hour before the start, for people with a spot', async () => {
    expect(await checkIn(db, id, 'a', true, minutes(29))).toBe(false);
    expect(await checkIn(db, id, 'a', true, minutes(30))).toBe(true);
    expect(await checkIn(db, id, 'waiting', true, minutes(30))).toBe(false);
  });

  it('keeps someone from giving up their spot, until it’s taken back', async () => {
    await checkIn(db, id, 'a', true, minutes(30));
    expect(await beforeCancelling(db, id, 'a', minutes(31))).toBe(null);
    expect(await cancelBooking(db, id, 'a', minutes(31))).toEqual({
      cancelled: false,
      here: true,
      promoted: [],
      offered: [],
    });
    expect(await statuses(id)).toMatchObject({ a: 'booked' });
    await checkIn(db, id, 'a', false, minutes(32));
    expect(await cancelBooking(db, id, 'a', minutes(33))).toMatchObject({ cancelled: true, here: false });
  });

  it('counts no-shows only when someone kept track', async () => {
    const totals = async () => (await insights(db, 'America/Los_Angeles', 4, minutes(48 * 60))).totals;
    expect(await totals()).toMatchObject({ booked: 2, expected: 0, missed: 0 });
    await checkIn(db, id, 'a', true, minutes(60));
    expect(await totals()).toMatchObject({ booked: 2, expected: 2, missed: 1 });
    // A slip of the finger, taken back.
    await checkIn(db, id, 'a', false, minutes(61));
    expect(await totals()).toMatchObject({ expected: 0, missed: 0 });
  });

  it('checks in people who didn’t book, even past the last spot, and can take it back', async () => {
    await addMembers('extra', 'host');
    await db.prepare(`UPDATE session SET host_id = 'host' WHERE id = ?`).bind(id).run();
    expect(await addWalkIn(db, id, 'extra', minutes(29))).toBe(null);
    expect(await addWalkIn(db, id, 'extra', minutes(60))).toEqual({
      id: 'extra',
      name: 'extra',
      over: null,
      pack: null,
    });
    for (const who of ['extra', 'a', 'host', 'nobody']) expect(await addWalkIn(db, id, who, minutes(61))).toBe(null);
    expect(await addWalkIn(db, id, 'waiting', minutes(61))).toEqual({
      id: 'waiting',
      name: 'waiting',
      over: null,
      pack: null,
    });
    expect(await statuses(id)).toEqual({ a: 'booked', b: 'booked', waiting: 'booked', extra: 'booked' });
    // Neither of the two who booked came, and the two who did were never expected.
    const { totals } = await insights(db, 'America/Los_Angeles', 4, minutes(48 * 60));
    expect(totals).toMatchObject({ booked: 4, expected: 2, missed: 2 });

    expect(await checkIn(db, id, 'extra', false, minutes(62))).toBe(true);
    expect(await checkIn(db, id, 'waiting', false, minutes(62))).toBe(true);
    expect(await statuses(id)).toEqual({ a: 'booked', b: 'booked', waiting: 'waitlisted' });
    expect(await tracked()).toBe(0);
  });

  it('lets staff know when someone couldn’t have booked it', async () => {
    await addMembers('late', 'busy');
    await db.prepare(`UPDATE member SET paid_through = '2026-05-31' WHERE id = 'late'`).run();
    await db.prepare(`UPDATE member SET weekly_limit = 1 WHERE id = 'busy'`).run();
    await book(db, await addSession(5), 'busy', NOW);
    expect(await addWalkIn(db, id, 'late', minutes(60))).toEqual({
      id: 'late',
      name: 'late',
      over: 'unpaid',
      pack: null,
    });
    expect(await addWalkIn(db, id, 'busy', minutes(60))).toEqual({
      id: 'busy',
      name: 'busy',
      over: 'week-used',
      pack: null,
    });
  });

  it('can say that nobody came, until someone did', async () => {
    expect(await setNobodyCame(db, id, true, minutes(59))).toBe(false);
    expect(await setNobodyCame(db, id, true, minutes(60))).toBe(true);
    expect(await tracked()).toBe(1);
    await checkIn(db, id, 'b', true, minutes(65));
    expect(await setNobodyCame(db, id, true, minutes(66))).toBe(false);
    await checkIn(db, id, 'b', false, minutes(67));
    expect(await tracked()).toBe(0);
  });
});
