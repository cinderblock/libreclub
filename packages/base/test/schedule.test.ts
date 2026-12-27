import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { book } from '../server/booking';
import { closedWeekdays, endSeries, extendSchedule, occurrences, planned, upcoming } from '../server/schedule';
import { addMembers, addSession, NOW } from './helpers';

const zone = 'America/Los_Angeles';
const series = {
  id: 1,
  weekdays: [1, 7],
  startTime: '06:00',
  durationMinutes: 60,
  startsOn: '2026-01-01',
  endsOn: null,
};

async function addSeries(weekdays: number[]) {
  const row = await env.DB.prepare(
    `INSERT INTO session_template (title, capacity, weekdays, start_time, duration_minutes, starts_on)
     VALUES ('Early', 10, ?, '06:00', 60, '2026-01-01') RETURNING id`,
  )
    .bind(JSON.stringify(weekdays))
    .first<{ id: number }>();
  return row!.id;
}

describe('schedule', () => {
  it('shows strangers what is coming up, counting the people waiting', async () => {
    await addMembers('a', 'b');
    const soon = new Date(NOW.getTime() + 3_600_000);
    const open = await addSession(3, soon);
    const full = await addSession(1, soon);
    const cancelled = await addSession(3, soon);
    await addSession(3, new Date(NOW.getTime() - 3_600_000));
    await env.DB.prepare(`UPDATE session SET status = 'cancelled' WHERE id = ?`).bind(cancelled).run();
    await book(env.DB, open, 'a', NOW);
    await book(env.DB, full, 'a', NOW);
    await book(env.DB, full, 'b', NOW);
    const shown = await upcoming(env.DB, NOW, 3);
    expect(shown.map(({ id, left }) => [id, left])).toEqual([
      [open, 2],
      [full, 0],
    ]);
  });

  it('keeps the same wall-clock time across a clock change', () => {
    const found = occurrences(series, zone, '2026-03-01', '2026-03-09');
    expect(found.map(o => [o.localDate, new Date(o.startsAt).toISOString()])).toEqual([
      ['2026-03-01', '2026-03-01T14:00:00.000Z'],
      ['2026-03-02', '2026-03-02T14:00:00.000Z'],
      ['2026-03-08', '2026-03-08T13:00:00.000Z'],
      ['2026-03-09', '2026-03-09T13:00:00.000Z'],
    ]);
  });

  it('respects the start and end of a series', () => {
    const short = { ...series, weekdays: [1, 2, 3, 4, 5, 6, 7], startsOn: '2026-06-03', endsOn: '2026-06-04' };
    expect(occurrences(short, zone, '2026-06-01', '2026-06-30').map(o => o.localDate)).toEqual([
      '2026-06-03',
      '2026-06-04',
    ]);
  });

  it('fills the coming weeks once, however often it runs', async () => {
    await addSeries([1, 2, 3, 4, 5, 6, 7]);
    // 5:00 AM at the club, so today's 6:00 AM still counts.
    expect(await extendSchedule(env.DB, zone, NOW)).toBe(29);
    expect(await extendSchedule(env.DB, zone, NOW)).toBe(0);
  });

  it('plans past the days that can be booked, without repeating any', async () => {
    await addSeries([1, 2, 3, 4, 5, 6, 7]);
    // Before the daily run, the last bookable day is only planned.
    expect((await planned(env.DB, zone, '2026-07-01', NOW)).sessions.map(s => s.localDate)).toEqual([
      '2026-06-29',
      '2026-06-30',
    ]);
    await extendSchedule(env.DB, zone, NOW);
    const { sessions, more } = await planned(env.DB, zone, '2026-07-01', NOW);
    expect(sessions.map(s => s.localDate)).toEqual(['2026-06-30']);
    expect(more).toBe(true);
    expect((await planned(env.DB, zone, '2026-06-15', NOW)).sessions).toEqual([]);
  });

  it('knows which weekdays never have anything', async () => {
    const closed = () => closedWeekdays(env.DB, '2026-06-01', '2026-06-01');
    expect(await closed()).toEqual([]);
    await addSeries([1, 2, 3, 4, 5]);
    expect(await closed()).toEqual([6, 7]);
    // A Sunday, even without a series.
    await env.DB.prepare(
      `INSERT INTO session (title, capacity, local_date, starts_at, ends_at) VALUES ('Once', 5, '2026-06-07', 1, 2)`,
    ).run();
    expect(await closed()).toEqual([6]);
    const saturdays = await addSeries([6]);
    expect(await closed()).toEqual([]);
    await env.DB.prepare(`UPDATE session_template SET ends_on = '2026-05-31' WHERE id = ?`).bind(saturdays).run();
    expect(await closed()).toEqual([6]);
  });

  it('has nothing more once every series has ended', async () => {
    const id = await addSeries([1]);
    await env.DB.prepare(`UPDATE session_template SET ends_on = '2026-07-07' WHERE id = ?`).bind(id).run();
    expect((await planned(env.DB, zone, '2026-07-01', NOW)).more).toBe(true);
    const { sessions, more } = await planned(env.DB, zone, '2026-07-08', NOW);
    expect(sessions.map(s => s.localDate)).toEqual(['2026-06-29', '2026-07-06']);
    expect(more).toBe(false);
  });

  it('ends a series, cancels what is left, and says who was booked', async () => {
    const id = await addSeries([1]);
    await extendSchedule(env.DB, zone, NOW);
    await addMembers('a');
    const next = await env.DB.prepare(`SELECT id FROM session ORDER BY starts_at LIMIT 1`).first<{ id: number }>();
    await book(env.DB, next!.id, 'a', NOW);
    expect(await endSeries(env.DB, id, '2026-06-01', NOW)).toEqual(['a']);
    const left = await env.DB.prepare(`SELECT count(*) AS n FROM session WHERE status = 'scheduled'`).first<{
      n: number;
    }>();
    expect(left!.n).toBe(0);
    expect(await extendSchedule(env.DB, zone, NOW)).toBe(0);
  });
});
