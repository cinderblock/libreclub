import type { Module } from '@libreclub/base/server/module';
import { clearDemo, fillDemo } from './server/demo';
import { trainingNotices } from './server/tell';
import { coachesFor, comingUp, lockOf, trainingOf, trainingPacks, upcomingOf } from './server/training';

/** Time with one of the hosts, for one person or a few together. */
export default {
  menu: [{ to: '/training', label: 'Training' }],
  manageMenu: [{ to: '/manage/training', label: 'Training' }],
  sessionLinks: async () => [],
  async waiting({ d1, club }, viewer) {
    const upcoming = await upcomingOf(d1, viewer.id, club.timeZone, new Date());
    const asked = upcoming.filter(row => row.coachId === viewer.id && row.status === 'asked');
    return { '/manage/training': asked.length };
  },
  async scheduleLinks({ d1 }, viewer) {
    const coaches = await coachesFor(d1, viewer.id);
    return coaches.length > 0 ? [{ to: '/training', label: 'Book training' }] : [];
  },
  comingUp,
  async scheduleEntries({ d1, club }, viewer, from, until) {
    const now = new Date();
    const training = await trainingOf(d1, viewer.id, from, until, now);
    return training.map(row => {
      const giving = row.coachId === viewer.id;
      const more = giving && row.people > 1 ? ` and ${row.people - 1} more` : '';
      return {
        key: `training-${row.id}`,
        title: 'Training',
        detail: `${giving ? row.member : row.coach}${more}`,
        standing:
          row.status === 'asked'
            ? giving
              ? 'Needs your answer'
              : 'Not confirmed yet'
            : giving
              ? `You’re the ${club.words.host.one}`
              : 'Booked',
        settled: row.status === 'booked',
        lock: lockOf(viewer, club, row, now),
        to: giving ? '/manage/training' : '/training',
        localDate: row.localDate,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
      };
    });
  },
  packs: [trainingPacks],
  notices: trainingNotices,
  demo: { clear: clearDemo, fill: fillDemo },
} satisfies Module as Module;
