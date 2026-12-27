import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { checkIn, keptTrack, setNobodyCame } from '../server/attendance';
import { book } from '../server/booking';
import { insights } from '../server/insights';
import { addMembers, addSession, NOW } from './helpers';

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

  it('counts no-shows only when someone kept track', async () => {
    const totals = async () => (await insights(db, 'America/Los_Angeles', 4, minutes(48 * 60))).totals;
    expect(await totals()).toMatchObject({ booked: 2, expected: 0, missed: 0 });
    await checkIn(db, id, 'a', true, minutes(60));
    expect(await totals()).toMatchObject({ booked: 2, expected: 2, missed: 1 });
    // A slip of the finger, taken back.
    await checkIn(db, id, 'a', false, minutes(61));
    expect(await totals()).toMatchObject({ expected: 0, missed: 0 });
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
