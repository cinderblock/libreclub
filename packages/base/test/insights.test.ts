import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { cancelBooking } from '../server/booking';
import { insights, summarize, type Held } from '../server/insights';
import { addMembers, addSession, NOW } from './helpers';

const zone = 'America/Los_Angeles';
const hour = 3_600_000;

/** One each week for four weeks, from Monday, May 4. */
function weekly(title: string, time: string, weekday: number, change: Partial<Held> = {}): Held[] {
  return [0, 1, 2, 3].map(week => {
    const date = Temporal.PlainDate.from('2026-05-04').add({ days: week * 7 + weekday - 1 });
    const startsAt = date.toZonedDateTime({ timeZone: zone, plainTime: time }).epochMilliseconds;
    return {
      title,
      hostId: 'casey',
      host: 'Casey',
      capacity: 10,
      minimum: null,
      localDate: date.toString(),
      startsAt,
      endsAt: startsAt + hour,
      cancelled: 0,
      booked: 6,
      waiting: 0,
      late: 0,
      came: null,
      walkIns: 0,
      current: 1,
      ...change,
    };
  });
}

const look = (...sessions: Held[][]) => summarize(sessions.flat(), zone, '2026-05-04', 4);

describe('insights', () => {
  it('finds what is too full, and the nearest time that day with room', () => {
    const { ideas } = look(
      weekly('Early', '06:00', 1, { booked: 10, waiting: 3 }),
      weekly('Next', '08:00', 1),
      weekly('Noon', '12:00', 1),
      weekly('Other day', '07:00', 2),
    );
    expect(ideas).toHaveLength(1);
    expect(ideas[0]).toMatchObject({ kind: 'full', slot: { title: 'Early', full: 4 }, room: { title: 'Next' } });
    const alone = look(weekly('Early', '06:00', 1, { booked: 10, waiting: 3 }), weekly('Noon', '12:00', 1));
    expect(alone.ideas).toMatchObject([{ kind: 'full', room: null }]);
  });

  it('finds what is quiet or short of its minimum, but not what has ended or only just started', () => {
    const { ideas } = look(
      weekly('Quiet', '06:00', 1, { booked: 2 }),
      weekly('Short', '07:00', 1, { booked: 4, minimum: 5 }),
      weekly('Ended', '08:00', 1, { booked: 1, current: 0 }),
      weekly('New', '09:00', 1, { booked: 1 }).slice(2),
      weekly('Fine', '10:00', 1),
    );
    expect(ideas.map(idea => [idea.kind, idea.slot.title])).toEqual([
      ['quiet', 'Quiet'],
      ['short', 'Short'],
    ]);
  });

  it('finds where people book and don’t come, if staff kept track often enough', () => {
    const { ideas, totals } = look(weekly('Missed', '06:00', 1, { came: 4 }), weekly('Fine', '07:00', 1, { came: 5 }), [
      ...weekly('Hardly tracked', '08:00', 1, { came: 0 }).slice(2),
      ...weekly('Hardly tracked', '08:00', 1).slice(0, 2),
    ]);
    expect(ideas.map(idea => [idea.kind, idea.slot.title])).toEqual([['missed', 'Missed']]);
    expect(totals).toMatchObject({ expected: 60, missed: 24 });
  });

  it('adds up days, hosts, and weeks, without what was cancelled', () => {
    const { totals, days, hosts, trend, cancelled } = look(
      weekly('A', '06:00', 1),
      weekly('B', '07:00', 1, { hostId: null, host: null }),
      weekly('C', '06:00', 3, { cancelled: 1, booked: 0 }),
    );
    expect(totals).toMatchObject({ sessions: 8, spots: 80, booked: 48 });
    expect(cancelled).toBe(4);
    expect(days).toMatchObject([{ weekday: 1, dates: 4, booked: 48 }]);
    expect(hosts.map(({ name, hours }) => [name, hours])).toEqual([
      ['Casey', 4],
      [null, 4],
    ]);
    expect(trend.map(week => week.booked)).toEqual([12, 12, 12, 12]);
  });

  it('compares only with weeks that had a schedule all along', () => {
    const sessions = weekly('A', '06:00', 1);
    expect(summarize(sessions, zone, '2026-05-18', 2).before).toMatchObject({ sessions: 2, booked: 12 });
    expect(summarize(sessions.slice(1), zone, '2026-05-18', 2).before).toBeNull();
  });

  it('keeps a weekly time together when the clocks change', () => {
    const at = (date: string): Held => ({
      ...weekly('A', '06:00', 1)[0]!,
      localDate: date,
      startsAt: Temporal.PlainDate.from(date).toZonedDateTime({ timeZone: zone, plainTime: '06:00' }).epochMilliseconds,
    });
    const { slots } = summarize([at('2026-03-02'), at('2026-03-09')], zone, '2026-03-01', 4);
    expect(slots).toMatchObject([{ sessions: 2, minutes: 360 }]);
  });

  it('counts late cancellations of spots, but not of places on the waitlist', async () => {
    await addMembers('early', 'late', 'waited');
    const id = await addSession(2);
    const book = (member: string, status: string) =>
      env.DB.prepare(`INSERT INTO booking (session_id, member_id, status, created_at) VALUES (?, ?, ?, 0)`)
        .bind(id, member, status)
        .run();
    await book('early', 'booked');
    await cancelBooking(env.DB, id, 'early', new Date(NOW.getTime() - 48 * hour));
    await book('late', 'booked');
    await book('waited', 'waitlisted');
    await cancelBooking(env.DB, id, 'waited', NOW);
    await cancelBooking(env.DB, id, 'late', NOW);
    const { totals } = await insights(env.DB, zone, 4, new Date(NOW.getTime() + 48 * hour));
    expect(totals).toMatchObject({ sessions: 1, booked: 0, waiting: 0, late: 1 });
  });
});
