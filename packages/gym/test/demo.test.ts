import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import demoSite from '../../base/demo';
import { resetDemo } from '../../base/server/demo';
import { NOW } from '../../base/test/helpers';
import { history, standings } from '../server/results';

const club = { ...demoSite.club, timeZone: 'America/Los_Angeles', demo: true };

it('fills a demo with workouts to log and results to compare, the same way every time', async () => {
  const all = async () =>
    (await env.DB.prepare(`SELECT id, member_id, part_id, score FROM gym_result ORDER BY id`).all()).results;
  await resetDemo(env.DB, club, NOW);
  const before = await all();
  expect(before.length).toBeGreaterThan(100);
  await resetDemo(env.DB, club, NOW);
  expect(await all()).toHaveLength(before.length);

  // The visitor has a history, but today is still theirs to log. 2026-06-01 is a Monday.
  expect((await history(env.DB, 'demo-member', 1)).length).toBeGreaterThan(2);
  const { shown, hidden } = await standings(env.DB, '2026-06-01', { id: 'demo-member', staff: false });
  expect(shown.length).toBeGreaterThan(3);
  expect(shown.some(row => row.mine)).toBe(false);
  expect(Object.keys(hidden).length).toBeGreaterThan(0);
});
