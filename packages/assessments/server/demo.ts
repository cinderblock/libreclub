/** Sample assessments for a demo: one member who has been at it for a while, and two who just started. */
import type { Module } from '../../base/server/module';
import { toStored } from './measures';

export const clearDemo: Module['demo']['clear'] = db => [db.prepare(`DELETE FROM assessment`)];

/** Pounds, pounds of muscle, percent of fat, visceral fat level, and a note. */
type Sample = [weight: number, muscle: number, fat: number, visceral: number, note: string];

/** Newest first, six weeks apart. */
const visitors: Sample[] = [
  [171.4, 76.3, 21.8, 7, 'Muscle is up again. Keep eating the way you do, and add one easy walk a week.'],
  [172.6, 75.4, 23.1, 7, ''],
  [174.9, 75.1, 24.6, 8, 'Hips move much better now. Next goal: a pull-up without the band.'],
  [175.2, 74, 25.9, 8, ''],
  [178.8, 73.8, 27.4, 9, ''],
  [180.5, 72.9, 28.7, 10, 'First visit. Wants to get stronger and keep up with the kids. Good shoulders, tight hips.'],
];

export const fillDemo: Module['demo']['fill'] = (db, { today, visitor }) => {
  const sample = (member: string, weeksAgo: number, [weight, muscle, fat, visceral, note]: Sample) => ({
    member,
    date: Temporal.PlainDate.from(today).subtract({ days: 5, weeks: weeksAgo }).toString(),
    measured: { weight: toStored('weight', weight, 'lb'), muscle: toStored('muscle', muscle, 'lb'), fat, visceral },
    note,
  });
  const samples = [
    ...visitors.map((values, i) => sample(visitor, i * 6, values)),
    sample('demo-3', 2, [148.2, 61.5, 24.3, 6, '']),
    sample('demo-3', 8, [149.8, 60.9, 25.4, 6, 'First visit.']),
    sample('demo-5', 4, [203.1, 92.4, 19.6, 8, 'First visit. Coming back after a year off.']),
  ];
  return [
    db
      .prepare(
        `INSERT INTO assessment (member_id, host_id, local_date, measured, unit, note)
         SELECT value ->> 'member', (SELECT id FROM member WHERE role = 'staff' LIMIT 1), value ->> 'date',
           value -> 'measured', 'lb', value ->> 'note'
         FROM json_each(?) ORDER BY value ->> 'date'`,
      )
      .bind(JSON.stringify(samples)),
  ];
};
