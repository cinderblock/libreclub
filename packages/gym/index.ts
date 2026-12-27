import type { Module } from '@libreclub/base/server/module';
import { clearDemo, fillDemo } from './server/demo';

/** Daily workouts, results, leaderboards, and personal records. */
export default {
  menu: [{ to: '/workouts', label: 'Workouts' }],
  manageMenu: [
    { to: '/manage/workouts', label: 'Workouts' },
    { to: '/manage/exercises', label: 'Exercises' },
  ],
  async sessionLinks({ d1 }, { localDate }) {
    const written = await d1.prepare(`SELECT 1 FROM gym_part WHERE local_date = ? LIMIT 1`).bind(localDate).first();
    return written ? [{ to: `/workouts?date=${localDate}`, label: 'See the workout' }] : [];
  },
  demo: { clear: clearDemo, fill: fillDemo },
} satisfies Module as Module;
