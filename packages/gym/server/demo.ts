/** Sample workouts and results for a demo. The same every time, so two first visitors get the same ids. */
import type { Module } from '@libreclub/base/server/module';
import { score, type Measure, type Performance } from './scoring';

const exercises: { name: string; measure: Measure; details?: string }[] = [
  { name: 'Deadlift', measure: 'load' },
  { name: 'Back Squat', measure: 'load' },
  { name: 'Overhead Press', measure: 'load' },
  { name: 'Strict Pull-ups', measure: 'reps', details: 'As many as you can without letting go.' },
  { name: '400 m Run', measure: 'time' },
  { name: '10-Minute Row', measure: 'distance' },
  {
    name: 'The Long Way Home',
    measure: 'time',
    details: '3 rounds for time:\n400 m run\n21 kettlebell swings\n12 pull-ups\n\nTime limit: 15 minutes',
  },
  {
    name: 'Rainy Tuesday',
    measure: 'rounds',
    details: 'As many rounds as you can in 12 minutes:\n5 push-ups\n10 air squats\n15 sit-ups',
  },
];

const warmUp = {
  title: 'Warm-up',
  details: '2 easy rounds:\n200 m jog\n10 lunges\n10 arm circles each way',
};

/** One for each weekday, from Monday. */
const week: { title: string; details: string; exercise?: string; measure?: Measure }[][] = [
  [
    warmUp,
    { title: 'Strength', details: 'Work up to a heavy set of 5, or to a max if you feel good.', exercise: 'Deadlift' },
    { title: 'Conditioning', details: '', exercise: 'Rainy Tuesday' },
  ],
  [warmUp, { title: 'Conditioning', details: 'Pace the first round.', exercise: 'The Long Way Home' }],
  [
    warmUp,
    { title: 'Strength', details: '5 sets of 5, adding weight each time. Log your top set.', exercise: 'Back Squat' },
    { title: 'Finisher', details: 'One try, then stretch.', exercise: '400 m Run' },
  ],
  [warmUp, { title: 'Endurance', details: 'Hold a pace you can talk at.', exercise: '10-Minute Row' }],
  [
    warmUp,
    { title: 'Strength', details: 'Work up to a heavy set of 3.', exercise: 'Overhead Press' },
    { title: 'Skill', details: 'Rest well, then one all-out set.', exercise: 'Strict Pull-ups' },
  ],
  [
    warmUp,
    {
      title: 'Partner workout',
      details: '20 minutes, taking turns round by round:\n10 wall balls\n8 burpees\n6 box jumps',
      measure: 'rounds',
    },
  ],
  [warmUp, { title: 'Open gym', details: 'Work on anything you like, or go for a heavy pull.', exercise: 'Deadlift' }],
];

/** Today is in the fourth week of a cycle of six. */
const WEEKS = 6;
const WEEKS_BEFORE = 3;
const lb = (pounds: number) => Math.round(pounds * 453.59237);

const nothing = { grams: null, reps: null, rounds: null, meters: null, milliseconds: null };

/** A believable result for someone. `strength` runs from 0 to 1, and `weeksAgo` makes older results a bit worse. */
function invent(
  exercise: string | null,
  strength: number,
  weeksAgo: number,
  turn: number,
): Omit<Performance, 'measure'> {
  const fives = (pounds: number) => lb(Math.round(pounds / 5) * 5 - weeksAgo * 5);
  switch (exercise) {
    case 'Deadlift': {
      const reps = [1, 5, 3][turn % 3]!;
      return { ...nothing, grams: fives((185 + strength * 220) * (1 - reps / 40)), reps };
    }
    case 'Back Squat':
      return { ...nothing, grams: fives(135 + strength * 160), reps: 5 };
    case 'Overhead Press':
      return { ...nothing, grams: fives(65 + strength * 85), reps: 3 };
    case 'Strict Pull-ups':
      return { ...nothing, reps: Math.max(1, Math.round(2 + strength * 16) - weeksAgo) };
    case '400 m Run':
      return { ...nothing, milliseconds: Math.round(118 - strength * 45 + weeksAgo * 2) * 1000 };
    case '10-Minute Row':
      return { ...nothing, meters: Math.round(1900 + strength * 850 - weeksAgo * 30) };
    case 'The Long Way Home':
      return strength < 0.15
        ? { ...nothing, reps: 71 + turn }
        : { ...nothing, milliseconds: Math.round(900 - strength * 330 + weeksAgo * 15) * 1000 };
    default:
      return { ...nothing, rounds: Math.round(6 + strength * 8), reps: (turn * 7) % 30 };
  }
}

export const clearDemo: Module['demo']['clear'] = db =>
  ['gym_result', 'gym_part', 'gym_exercise', 'gym_profile'].map(table => db.prepare(`DELETE FROM ${table}`));

export const fillDemo: Module['demo']['fill'] = (db, { today, visitor }) => {
  const idOf = (name: string) => exercises.findIndex(exercise => exercise.name === name) + 1;
  const start = Temporal.PlainDate.from(today);
  const firstDay = 1 - start.dayOfWeek - WEEKS_BEFORE * 7;
  const parts = Array.from({ length: WEEKS * 7 }, (_, i) => firstDay + i)
    .flatMap(daysFromNow => {
      const date = start.add({ days: daysFromNow });
      return week[date.dayOfWeek - 1]!.map((part, i) => ({
        ...part,
        daysFromNow,
        date: date.toString(),
        cycle: `demo-${date.dayOfWeek}-${i}`,
      }));
    })
    .map((part, i) => ({
      id: i + 1,
      date: part.date,
      title: part.title,
      details: part.details,
      exercise: part.exercise ? idOf(part.exercise) : null,
      measure: exercises.find(exercise => exercise.name === part.exercise)?.measure ?? part.measure ?? null,
      daysFromNow: part.daysFromNow,
      cycle: part.cycle,
    }));

  // The visitor is person 0, and hasn't logged today's yet, so there's something to try.
  const results = parts.flatMap(part => {
    const { measure } = part;
    if (!measure || part.daysFromNow > 0) return [];
    const name = part.exercise ? exercises[part.exercise - 1]!.name : null;
    const people = Array.from({ length: 13 }, (_, person) => person).filter(person =>
      person === 0 ? part.daysFromNow < 0 : (person * 5 + part.id) % 3 > 0,
    );
    return people.map(person => {
      const strength = person === 0 ? 0.45 : ((person * 37) % 100) / 100;
      const done = { measure, ...invent(name, strength, Math.floor(-part.daysFromNow / 7), person + part.id) };
      // Whoever is last on a workout scaled it. Lifts have no such thing.
      const scaled = measure !== 'load' && person % 6 === 5 ? 1 : 0;
      return { ...done, person, part: part.id, exercise: part.exercise, date: part.date, scaled, score: score(done) };
    });
  });

  const rows = (values: unknown) => JSON.stringify(values);
  return [
    db
      .prepare(
        `INSERT INTO gym_exercise (id, name, measure, details)
         SELECT key + 1, value ->> 'name', value ->> 'measure', coalesce(value ->> 'details', '') FROM json_each(?)`,
      )
      .bind(rows(exercises)),
    db
      .prepare(
        `INSERT INTO gym_part (id, local_date, title, details, exercise_id, measure, cycle)
         SELECT p.value ->> 'id', p.value ->> 'date', p.value ->> 'title', p.value ->> 'details', p.value ->> 'exercise',
           p.value ->> 'measure', p.value ->> 'cycle'
         FROM json_each(?) p`,
      )
      .bind(rows(parts)),
    db
      .prepare(
        `INSERT INTO gym_result (member_id, part_id, exercise_id, local_date, measure, grams, reps, rounds, meters,
           milliseconds, scaled, score)
         SELECT m.id, r.value ->> 'part', r.value ->> 'exercise', r.value ->> 'date', r.value ->> 'measure',
           r.value ->> 'grams', r.value ->> 'reps', r.value ->> 'rounds', r.value ->> 'meters',
           r.value ->> 'milliseconds', r.value ->> 'scaled', r.value ->> 'score'
         FROM json_each(?1) r JOIN (
           SELECT id, row_number() OVER (ORDER BY id <> ?2, id) - 1 AS person FROM member WHERE role = 'member'
         ) m ON m.person = r.value ->> 'person'
         ORDER BY r.key`,
      )
      .bind(rows(results), visitor),
    // Most people share. The visitor hasn't chosen to, as a new member wouldn't have.
    db
      .prepare(
        `INSERT INTO gym_profile (member_id, unit, share_results)
         SELECT id, 'lb', rowid % 5 > 0 FROM member WHERE role = 'member' AND id <> ?`,
      )
      .bind(visitor),
  ];
};
