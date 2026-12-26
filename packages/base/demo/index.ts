/**
 * The project's own demo. `DEMO_DIR` swaps this folder for another with the same two files.
 */
import type { Demo } from '../server/site';

export default {
  club: {
    name: 'LibreClub Demo',
    color: '#087f5b',
    words: { session: { one: 'class', many: 'classes' }, host: { one: 'coach', many: 'coaches' } },
  },
  series: [
    { title: 'Early Bird', weekdays: [1, 2, 3, 4, 5], startTime: '06:00', durationMinutes: 60, capacity: 10 },
    { title: 'Lunch Hour', weekdays: [1, 3, 5], startTime: '12:00', durationMinutes: 45, capacity: 8 },
    { title: 'After Work', weekdays: [1, 2, 3, 4], startTime: '17:30', durationMinutes: 60, capacity: 12 },
    {
      title: 'Beginners Welcome',
      weekdays: [2, 4],
      startTime: '18:45',
      durationMinutes: 60,
      capacity: 6,
      minimum: 3,
    },
    { title: 'Weekend Open', weekdays: [6, 7], startTime: '09:00', durationMinutes: 90, capacity: 14 },
  ],
} satisfies Demo as Demo;
