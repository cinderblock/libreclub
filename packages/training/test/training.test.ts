import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { packsOf, removePack } from '../../base/server/packs';
import { removeVisitor } from '../../base/server/visitors';
import { addMembers, addSession, NOW } from '../../base/test/helpers';
import {
  addDayOff,
  addHours,
  answer,
  ask,
  cancel,
  coachesFor,
  coachSettings,
  hoursOf,
  openings,
  removeHours,
  saveSettings,
  upcomingOf,
  type Request,
  type Settings,
} from '../server/training';

const db = env.DB;
const ZONE = 'America/Los_Angeles';
/** NOW is 5 AM there on this Monday. */
const TODAY = '2026-06-01';
const TUESDAY = '2026-06-02';
const at = (hour: number, minute = 0) => hour * 60 + minute;

const usual: Settings = { offers: true, minutes: 60, mostPeople: 2, asksFirst: false, noticeHours: 0, note: '' };
const set = (more: Partial<Settings>) => saveSettings(db, 'coach', { ...usual, ...more });

beforeEach(async () => {
  await addMembers('coach', 'other', 'ana', 'ben');
  await db.prepare(`UPDATE member SET role = 'staff' WHERE id IN ('coach', 'other')`).run();
  await set({});
  await addHours(db, 'coach', [1, 2], at(8), at(11));
});

const request = (more: Partial<Request> = {}): Request => ({
  coach: 'coach',
  member: 'ana',
  date: TUESDAY,
  minutes: at(9),
  people: 1,
  note: '',
  ...more,
});
const book = (more?: Partial<Request>, now = NOW) => ask(db, request(more), ZONE, now);

async function open(date = TUESDAY, viewer = 'ben', now = NOW) {
  const days = await openings(db, await coachSettings(db, 'coach'), viewer, ZONE, now);
  return days.find(day => day.date === date)?.times.map(({ minutes }) => minutes / 60) ?? [];
}

describe('open times', () => {
  it('follow the hours, for as long as the schedule is filled in', async () => {
    const days = await openings(db, await coachSettings(db, 'coach'), 'ana', ZONE, NOW);
    expect(days.map(({ date }) => date)).toEqual(
      ['01', '02', '08', '09', '15', '16', '22', '23'].map(day => `2026-06-${day}`),
    );
    expect(days[1]!.times[0]).toEqual({ minutes: at(8), startsAt: Date.parse('2026-06-02T08:00-07:00') });
    expect(await open()).toEqual([8, 9, 10]);
    await set({ minutes: 90 });
    expect(await open()).toEqual([8, 9.5]);
  });

  it('leave out what’s taken, days off, and anything too soon', async () => {
    await book();
    expect(await open()).toEqual([8, 10]);
    // An hour they're running something else, from 10:30.
    await addSession(5, new Date('2026-06-02T10:30-07:00'), 'coach');
    expect(await open()).toEqual([8]);
    await set({ noticeHours: 4 });
    expect(await open(TODAY)).toEqual([9, 10]);
    await addDayOff(db, 'coach', TODAY);
    expect(await open(TODAY)).toEqual([]);
  });

  it('leave out the member’s own training with someone else', async () => {
    await saveSettings(db, 'other', usual);
    await addHours(db, 'other', [2], at(9), at(10));
    await book({ coach: 'other', member: 'ben' });
    expect(await open(TUESDAY, 'ben')).toEqual([8, 10]);
    expect(await open(TUESDAY, 'ana')).toEqual([8, 9, 10]);
  });
});

describe('booking', () => {
  it('goes straight in, or waits for a yes, as the host chose', async () => {
    expect(await book()).toMatchObject({ status: 'booked' });
    await set({ asksFirst: true });
    const asked = (await book({ minutes: at(10) }))!;
    expect(asked.status).toBe('asked');
    // Held until they answer.
    expect(await book({ member: 'ben', minutes: at(10) })).toBe(null);
    expect(await answer(db, asked.id, 'other', true, NOW)).toBe(null);
    expect(await answer(db, asked.id, 'coach', false, NOW)).toEqual({ coachId: 'coach', memberId: 'ana' });
    expect(await answer(db, asked.id, 'coach', true, NOW)).toBe(null);
    expect(await book({ member: 'ben', minutes: at(10) })).toMatchObject({ status: 'asked' });
  });

  it('takes a time once, even when two people ask at the same moment', async () => {
    const answers = await Promise.all([book(), book({ member: 'ben' })]);
    expect(answers.filter(Boolean)).toHaveLength(1);
  });

  it('refuses whatever isn’t offered', async () => {
    const refused = async (more: Partial<Request>, now = NOW) => expect(await book(more, now)).toBe(null);
    await refused({ minutes: at(9, 30) });
    await refused({ minutes: at(11) });
    await refused({ date: '2026-06-03' });
    await refused({ people: 3 });
    await refused({ member: 'coach' });
    await refused({ coach: 'other' });
    // Further than the schedule is filled in.
    await refused({ date: '2026-06-29' });
    await refused({}, new Date('2026-06-02T09:01-07:00'));
    await set({ noticeHours: 48 });
    await refused({});
    await set({});
    await addSession(5, new Date('2026-06-02T08:30-07:00'), 'coach');
    await refused({});
    await addDayOff(db, 'coach', '2026-06-08');
    await refused({ date: '2026-06-08' });
    await set({ offers: false });
    await refused({ minutes: at(10) });
    await set({});
    expect(await book({ minutes: at(10), people: 2 })).toMatchObject({ status: 'booked' });
    await db.prepare(`UPDATE member SET role = 'member' WHERE id = 'coach'`).run();
    await refused({ date: '2026-06-09' });
  });

  it('can be cancelled by either side until it starts, which frees the time', async () => {
    const { id } = (await book())!;
    expect(await cancel(db, id, 'ben', NOW)).toBe(null);
    expect(await cancel(db, id, 'ana', new Date('2026-06-02T09:00-07:00'))).toBe(null);
    expect(await cancel(db, id, 'ana', NOW)).toEqual({ coachId: 'coach', memberId: 'ana' });
    const again = (await book({ member: 'ben' }))!;
    expect(await cancel(db, again.id, 'coach', NOW)).toEqual({ coachId: 'coach', memberId: 'ben' });
  });

  it('shows both sides what’s coming, without requests nobody answered in time', async () => {
    await book({ people: 2, note: 'Squats' });
    await set({ asksFirst: true });
    await book({ member: 'ben', minutes: at(10) });
    const seen = async (person: string | null, now = NOW) =>
      (await upcomingOf(db, person, ZONE, now)).map(row => `${row.member} ${row.status}`);
    expect(await seen('coach')).toEqual(['ana booked', 'ben asked']);
    expect(await seen('ana')).toEqual(['ana booked']);
    expect(await seen('other')).toEqual([]);
    expect(await seen(null)).toHaveLength(2);
    expect(await seen('coach', new Date('2026-06-02T10:00-07:00'))).toEqual([]);
  });
});

describe('packs', () => {
  const give = (uses: number, endsOn: string | null = null) =>
    db
      .prepare(
        `INSERT INTO pack (member_id, name, kind, uses, ends_on, created_at) VALUES ('ana', 'Five', 'training', ?, ?, 0)`,
      )
      .bind(uses, endsOn)
      .run();
  const left = async (now = NOW) => (await packsOf(db, 'ana', now)).map(pack => pack.left);
  const require = () => db.prepare(`INSERT INTO pack_rule (kind) VALUES ('training')`).run();

  it('are used when there is one, and only needed if the club says so', async () => {
    await give(1);
    expect(await book()).toMatchObject({ status: 'booked' });
    expect(await left()).toEqual([0]);
    expect(await book({ minutes: at(8) })).toMatchObject({ status: 'booked' });
    await require();
    expect(await book({ minutes: at(10) })).toBe(null);
    // One for sessions doesn't help.
    await db
      .prepare(`INSERT INTO pack (member_id, name, kind, uses, created_at) VALUES ('ana', 'Ten', 'session', 10, 0)`)
      .run();
    expect(await book({ minutes: at(10) })).toBe(null);
    await give(1, '2026-06-01');
    expect(await book({ minutes: at(10) })).toBe(null);
    await give(1, TUESDAY);
    expect(await book({ minutes: at(10) })).toMatchObject({ status: 'booked' });
  });

  it('can’t be overdrawn by two requests at the same moment', async () => {
    await require();
    await give(1);
    const answers = await Promise.all([book(), book({ minutes: at(8) }), book({ minutes: at(10) })]);
    expect(answers.filter(Boolean)).toHaveLength(1);
  });

  it('hold one for a request, until it’s declined or nobody answers in time', async () => {
    await give(1);
    await set({ asksFirst: true });
    const first = (await book())!;
    expect(await left()).toEqual([0]);
    await answer(db, first.id, 'coach', false, NOW);
    expect(await left()).toEqual([1]);
    await book({ minutes: at(10) });
    expect(await left()).toEqual([0]);
    expect(await left(new Date('2026-06-02T10:00-07:00'))).toEqual([1]);
  });

  it('get it back when it’s cancelled in time or by the host, and not when the member is late', async () => {
    await give(3);
    const early = new Date('2026-06-01T08:59-07:00');
    const late = new Date('2026-06-01T09:00-07:00');
    const lateFor = async (now: Date) => (await upcomingOf(db, 'ana', ZONE, now)).map(row => row.late);
    const first = (await book({}, early))!;
    expect(await lateFor(early)).toEqual([0]);
    await cancel(db, first.id, 'ana', early);
    expect(await left()).toEqual([3]);
    const past = new Date(late.getTime() + 15 * 60_000);
    const second = (await book({}, late))!;
    expect(await lateFor(late)).toEqual([0]);
    expect(await lateFor(past)).toEqual([1]);
    await cancel(db, second.id, 'coach', late);
    expect(await left()).toEqual([3]);
    // A request nobody has said yes to costs nothing.
    await set({ asksFirst: true });
    const third = (await book({}, late))!;
    await cancel(db, third.id, 'ana', past);
    expect(await left()).toEqual([3]);
    // The few minutes to take it back start when the host says yes.
    const confirmed = (await book({}, late))!;
    await answer(db, confirmed.id, 'coach', true, past);
    expect(await lateFor(past)).toEqual([0]);
    await cancel(db, confirmed.id, 'ana', past);
    expect(await left()).toEqual([3]);
    await set({});
    const fourth = (await book({}, late))!;
    await cancel(db, fourth.id, 'ana', past);
    expect(await left()).toEqual([2]);
    const [pack] = await packsOf(db, 'ana', late);
    expect(await removePack(db, pack!.id, late)).toBe(false);
  });
});

describe('hours', () => {
  it('never overlap, and only their owner removes them', async () => {
    expect(await addHours(db, 'coach', [2, 3], at(10), at(12))).toBe(1);
    expect(await addHours(db, 'coach', [2], at(11), at(12))).toBe(1);
    const [first] = await hoursOf(db, 'coach');
    await removeHours(db, 'other', first!.id);
    expect(await hoursOf(db, 'coach')).toHaveLength(4);
    await removeHours(db, 'coach', first!.id);
    expect(await hoursOf(db, 'coach')).toHaveLength(3);
  });

  it('are needed before members see someone', async () => {
    await saveSettings(db, 'other', usual);
    expect((await coachesFor(db, 'ana')).map(({ id }) => id)).toEqual(['coach']);
    // Nobody books themselves.
    expect(await coachesFor(db, 'coach')).toEqual([]);
    await set({ offers: false });
    expect(await coachesFor(db, 'ana')).toEqual([]);
  });
});

it('keeps a visitor from being removed while they have training ahead', async () => {
  await db.prepare(`UPDATE member SET visitor = 1 WHERE id = 'ana'`).run();
  const { id } = (await book())!;
  expect(await removeVisitor(db, 'ana', NOW)).toBe(false);
  await cancel(db, id, 'ana', NOW);
  expect(await removeVisitor(db, 'ana', NOW)).toBe(true);
});
