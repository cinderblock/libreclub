/**
 * Sample training for a demo: one host confirms each request, and the other takes bookings right away. The visitor's
 * comes from a pack.
 */
import type { Module } from '../../base/server/module';

export const clearDemo: Module['demo']['clear'] = db =>
  ['training_booking', 'training_day_off', 'training_hours', 'training_coach'].map(table =>
    db.prepare(`DELETE FROM ${table}`),
  );

const HOUR = 60;

export const fillDemo: Module['demo']['fill'] = (db, { today, now, timeZone, visitor }) => {
  /** The first of these weekdays that's at least this many days away. */
  const next = (days: number, weekdays: number[]) => {
    let date = Temporal.PlainDate.from(today).add({ days });
    while (!weekdays.includes(date.dayOfWeek)) date = date.add({ days: 1 });
    return date;
  };
  const book = (role: 'staff' | 'owner', member: string, date: Temporal.PlainDate, time: string, more: object) => {
    const starts = date.toZonedDateTime({ timeZone, plainTime: time });
    return {
      role,
      member,
      date: date.toString(),
      starts: starts.epochMilliseconds,
      ends: starts.add({ minutes: role === 'staff' ? 60 : 45 }).epochMilliseconds,
      people: 1,
      note: '',
      status: 'booked',
      ...more,
    };
  };
  const weekdays = [1, 2, 3, 4, 5];
  const bookings = [
    book('owner', visitor, next(1, [2, 4]), '10:45', { note: 'Working on my first pull-up.' }),
    book('staff', 'demo-5', next(1, weekdays), '08:00', {}),
    book('staff', 'demo-3', next(2, weekdays), '09:00', {
      people: 2,
      note: 'My partner wants to try it too.',
      status: 'asked',
    }),
  ];
  const hours = [
    ...weekdays.flatMap(weekday => [
      { role: 'staff', weekday, starts: 8 * HOUR, ends: 11 * HOUR },
      { role: 'staff', weekday, starts: 14 * HOUR, ends: 16 * HOUR },
    ]),
    ...[2, 4].map(weekday => ({ role: 'owner', weekday, starts: 10 * HOUR, ends: 13 * HOUR })),
  ];
  return [
    db.prepare(`INSERT INTO pack_type (name, kind, uses, days) VALUES ('5 one-on-ones', 'training', 5, 90)`),
    db
      .prepare(
        `INSERT INTO pack (member_id, name, kind, uses, ends_on, created_at)
         SELECT ?1, name, kind, uses, ?2, ?3 FROM pack_type WHERE kind = 'training'`,
      )
      .bind(visitor, Temporal.PlainDate.from(today).add({ days: 75 }).toString(), now.getTime()),
    db.prepare(
      `INSERT INTO training_coach (member_id, offers, minutes, most_people, asks_first, notice_hours, note)
       SELECT id, 1, iif(role = 'staff', 60, 45), iif(role = 'staff', 3, 1), role = 'staff', 24,
         iif(role = 'staff', 'Strength, technique, or getting back after a break. Bring a friend if you like.',
           'Short and focused. Tell me what you want to work on.')
       FROM member WHERE role <> 'member'`,
    ),
    db
      .prepare(
        `INSERT INTO training_hours (coach_id, weekday, starts, ends)
         SELECT m.id, h.value ->> 'weekday', h.value ->> 'starts', h.value ->> 'ends'
         FROM json_each(?) h JOIN member m ON m.role = h.value ->> 'role' ORDER BY h.key`,
      )
      .bind(JSON.stringify(hours)),
    db
      .prepare(
        `INSERT INTO training_booking (coach_id, member_id, local_date, starts_at, ends_at, people, note, status, created_at, pack_id)
         SELECT m.id, b.value ->> 'member', b.value ->> 'date', b.value ->> 'starts', b.value ->> 'ends',
           b.value ->> 'people', b.value ->> 'note', b.value ->> 'status', ?2,
           (SELECT id FROM pack WHERE member_id = b.value ->> 'member' AND kind = 'training')
         FROM json_each(?1) b JOIN member m ON m.role = b.value ->> 'role' ORDER BY b.key`,
      )
      .bind(JSON.stringify(bookings), now.getTime()),
  ];
};
