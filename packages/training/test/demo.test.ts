import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { expect, it } from 'vitest';
import demoSite from '../../base/demo';
import { newClub } from '../../base/server/config';
import { resetDemo } from '../../base/server/demo';
import type { OutgoingEmail } from '../../base/server/email';
import * as schema from '../../base/server/schema';
import { NOW } from '../../base/test/helpers';
import { tellTraining } from '../server/tell';
import { ask, coachesFor, openings, upcomingOf } from '../server/training';

const ZONE = 'America/Los_Angeles';
const club = { ...demoSite.club, timeZone: ZONE, demo: true };

it('fills a demo with one booked and one to answer, on any day of the week', async () => {
  for (let day = 0; day < 7; day++) {
    const now = new Date(NOW.getTime() + day * 86_400_000);
    await resetDemo(env.DB, club, now);
    const mine = await upcomingOf(env.DB, 'demo-member', ZONE, now);
    expect(mine.map(row => [row.coachId, row.status])).toEqual([['demo-owner', 'booked']]);
    const given = await upcomingOf(env.DB, 'demo-staff', ZONE, now);
    expect(given.map(row => row.status).sort()).toEqual(['asked', 'booked']);
    const coaches = await coachesFor(env.DB, 'demo-member');
    expect(coaches.map(({ name }) => name)).toEqual(['Casey Lind', 'Riley Okafor']);
    for (const coach of coaches)
      expect((await openings(env.DB, coach, 'demo-member', ZONE, now)).length).toBeGreaterThan(3);
    // Each was at a time that could have been booked.
    for (const row of [...mine, ...given]) {
      await env.DB.prepare(`DELETE FROM training_booking WHERE id = ?`).bind(row.id).run();
      const coach = coaches.find(({ id }) => id === row.coachId)!;
      const days = await openings(env.DB, coach, row.memberId, ZONE, new Date(now.getTime() - 86_400_000));
      const times = days.find(({ date }) => date === row.localDate)?.times.map(({ startsAt }) => startsAt);
      expect(times).toContain(row.startsAt);
    }
  }
});

it('tells the other person, wherever they chose to hear it', async () => {
  await resetDemo(env.DB, club, NOW);
  const emails: OutgoingEmail[] = [];
  const app = {
    club: { ...newClub, name: 'Test Club', timeZone: ZONE, demo: false, logo: null, icon: null, appIcon: null },
    d1: env.DB,
    db: drizzle(env.DB, { schema }),
    email: { send: async (email: OutgoingEmail) => void emails.push(email) },
    origin: 'https://club.test',
    push: undefined,
  };
  const wanted = { coach: 'demo-staff', member: 'demo-member', date: '2026-06-08', minutes: 14 * 60 };
  const { id } = (await ask(env.DB, { ...wanted, people: 2, note: 'Squats' }, ZONE, NOW))!;
  await tellTraining(app, id, 'asked', 'demo-member');
  await tellTraining(app, id, 'accepted', 'demo-staff');
  expect(emails.map(({ to, subject }) => [to, subject])).toEqual([
    ['casey.lind@demo.invalid', 'Morgan Reyes asks for training, Monday, June 8 at 2:00 PM'],
    ['morgan.reyes@demo.invalid', "You're in: training with Casey Lind, Monday, June 8 at 2:00 PM"],
  ]);
  expect(emails[0]!.text).toContain('2 people.');
  expect(emails[0]!.text).toContain('They wrote: Squats');
  expect(emails[0]!.text).toContain('https://club.test/manage/training');
  expect(emails[1]!.text).toContain('https://club.test/training');

  await env.DB.prepare(`INSERT INTO notice_choice VALUES ('demo-staff', 'training-given', 1, 0)`).run();
  await tellTraining(app, id, 'cancelled', 'demo-member');
  expect(emails).toHaveLength(2);
});
