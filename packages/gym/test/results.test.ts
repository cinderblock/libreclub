import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { addMembers } from '../../base/test/helpers';
import { addExercise, addPart, changeExercise, changePart, removeExercise, removePart } from '../server/plan';
import { readPerformance } from '../server/read';
import {
  heaviestSets,
  history,
  logResult,
  partsOn,
  profile,
  recordIds,
  removeResult,
  setSharing,
  standings,
} from '../server/results';
import { inUnit, type Performance } from '../server/scoring';

const TODAY = '2026-06-10';
const plan = { title: 'Strength', details: '' };
const lift = (weight: number, reps: number) =>
  readPerformance('load', { weight: String(weight), reps: String(reps), unit: 'lb' }).done!;
const time = (text: string) => readPerformance('time', { time: text }).done!;
const entry = (done: Performance, scaled = false) => ({ done, scaled, note: '' });

let deadlift: number;
let run: number;
beforeEach(async () => {
  await addMembers('ana', 'ben', 'cy');
  deadlift = (await addExercise(env.DB, { name: 'Deadlift', measure: 'load', details: '' }))!;
  run = (await addExercise(env.DB, { name: 'Run', measure: 'time', details: '' }))!;
});

const log = (who: string, exercise: number, done: Performance, date = TODAY, scaled = false) =>
  logResult(env.DB, who, { exercise, date }, entry(done, scaled), TODAY);

describe('results', () => {
  it('knows a personal record, whether it was a single or a set', async () => {
    expect(await log('ana', deadlift, lift(300, 1))).toBe('first');
    expect(await log('ana', deadlift, lift(250, 5))).toBe('logged');
    expect(await log('ana', deadlift, lift(275, 5))).toBe('best');
    expect(await log('ana', deadlift, lift(275, 5))).toBe('logged');
    // Someone else's results, and other exercises, don't matter.
    expect(await log('ben', deadlift, lift(100, 1))).toBe('first');
    expect(await log('ana', run, time('1:30'))).toBe('first');
    expect(await log('ana', run, time('1:20'))).toBe('best');
  });

  it('never lets a scaled result beat one done as written', async () => {
    await log('ana', run, time('2:00'));
    expect(await log('ana', run, time('1:00'), TODAY, true)).toBe('logged');
    expect(await log('ben', run, time('1:00'), TODAY, true)).toBe('first');
    expect(await log('ben', run, time('2:00'))).toBe('best');
  });

  it('marks the records in a history, by date rather than by when they were logged', async () => {
    await log('ana', deadlift, lift(300, 1), '2026-06-05');
    await log('ana', deadlift, lift(280, 1), '2026-06-01');
    await log('ana', deadlift, lift(290, 1), '2026-06-07');
    const results = await history(env.DB, 'ana', deadlift);
    const records = recordIds(results);
    expect(results.filter(row => records.includes(row.id)).map(row => row.localDate)).toEqual(['2026-06-05']);
  });

  it('lists the heaviest set at each number of reps, without ones a longer set covers', async () => {
    await log('ana', deadlift, lift(300, 1));
    await log('ana', deadlift, lift(260, 3));
    await log('ana', deadlift, lift(270, 5));
    await log('ana', deadlift, lift(200, 10));
    await log('ana', deadlift, lift(190, 10));
    const sets = heaviestSets(await history(env.DB, 'ana', deadlift));
    expect(sets.map(set => `${inUnit(set.grams!, 'lb')} x ${set.reps}`)).toEqual(['300 x 1', '270 x 5', '200 x 10']);
  });

  it('adds a day’s result to the exercise’s history, and replaces it when logged again', async () => {
    const part = (await addPart(env.DB, TODAY, { ...plan, scoring: `exercise:${deadlift}` }))!;
    await log('ana', deadlift, lift(200, 1), '2026-06-01');
    expect(await logResult(env.DB, 'ana', { part }, entry(lift(250, 1)), TODAY, 'kg')).toBe('best');
    expect(await logResult(env.DB, 'ana', { part }, entry(lift(150, 1)), TODAY)).toBe('logged');
    const results = await history(env.DB, 'ana', deadlift);
    expect(results.map(row => row.localDate)).toEqual([TODAY, '2026-06-01']);
    expect(inUnit(results[0]!.grams!, 'lb')).toBe(150);
    expect((await profile(env.DB, 'ana')).unit).toBe('kg');
    // The most used unit here is the first guess for everyone else.
    expect((await profile(env.DB, 'ben')).unit).toBe('kg');
  });

  it('refuses what doesn’t fit: another measure, a day to come, or nothing to log', async () => {
    const part = async (date: string, scoring: 'none' | 'time') => (await addPart(env.DB, date, { ...plan, scoring }))!;
    const attempt = (id: number) => logResult(env.DB, 'ana', { part: id }, entry(time('1:00')), TODAY);
    expect(await attempt(await part(TODAY, 'time'))).toBe('first');
    expect(await attempt(await part(TODAY, 'none'))).toBe(undefined);
    expect(await attempt(await part('2026-06-11', 'time'))).toBe(undefined);
    expect(await attempt(999)).toBe(undefined);
    expect(await log('ana', deadlift, time('1:00'))).toBe(undefined);
    expect(await log('ana', run, time('1:00'), '2026-06-11')).toBe(undefined);
  });

  it('removes only the member’s own', async () => {
    await log('ana', deadlift, lift(200, 1));
    const [result] = await history(env.DB, 'ana', deadlift);
    await removeResult(env.DB, 'ben', result!.id);
    expect(await history(env.DB, 'ana', deadlift)).toHaveLength(1);
    await removeResult(env.DB, 'ana', result!.id);
    expect(await history(env.DB, 'ana', deadlift)).toHaveLength(0);
  });
});

describe('leaderboard', () => {
  it('ranks best first and keeps private results from other members', async () => {
    const part = (await addPart(env.DB, TODAY, { ...plan, scoring: 'time' }))!;
    await logResult(env.DB, 'ana', { part }, entry(time('9:00')), TODAY);
    await logResult(env.DB, 'ben', { part }, entry(time('8:00')), TODAY);
    await logResult(env.DB, 'cy', { part }, entry(time('5:00'), true), TODAY);
    await setSharing(env.DB, 'cy', true);
    const seen = async (id: string, staff = false) => {
      const { shown, hidden } = await standings(env.DB, TODAY, { id, staff });
      return [shown.map(row => row.name), hidden[part] ?? 0];
    };
    expect(await seen('ana')).toEqual([['ana', 'cy'], 1]);
    expect(await seen('cy')).toEqual([['cy'], 2]);
    expect(await seen('coach', true)).toEqual([['ben', 'ana', 'cy'], 0]);
    await setSharing(env.DB, 'ben', true);
    expect(await seen('ana')).toEqual([['ben', 'ana', 'cy'], 0]);
  });
});

describe('writing workouts', () => {
  it('takes what counts from the exercise', async () => {
    await addPart(env.DB, TODAY, { ...plan, scoring: `exercise:${run}` });
    expect((await partsOn(env.DB, TODAY))[0]).toMatchObject({ exercise: 'Run', measure: 'time' });
    expect(await addPart(env.DB, TODAY, { ...plan, scoring: 'exercise:999' })).toBe(null);
  });

  it('keeps what counts, and the part itself, once someone has logged a result', async () => {
    const part = (await addPart(env.DB, TODAY, { ...plan, scoring: 'none' }))!;
    expect(await changePart(env.DB, part, { ...plan, scoring: 'exercise:999' })).toBe(false);
    expect(await changePart(env.DB, part, { ...plan, scoring: `exercise:${run}` })).toBe(true);
    await logResult(env.DB, 'ana', { part }, entry(time('1:00')), TODAY);
    expect(await changePart(env.DB, part, { ...plan, scoring: 'reps' })).toBe(false);
    expect(await changePart(env.DB, part, { ...plan, scoring: 'time' })).toBe(false);
    expect(await changePart(env.DB, part, { ...plan, title: 'New', scoring: `exercise:${run}` })).toBe(true);
    expect(await removePart(env.DB, part)).toBe(false);
    const empty = (await addPart(env.DB, TODAY, { ...plan, scoring: 'none' }))!;
    expect(await removePart(env.DB, empty)).toBe(true);
  });

  it('refuses a second exercise with the same name, and removing one in use', async () => {
    expect(await addExercise(env.DB, { name: 'DEADLIFT', measure: 'reps', details: '' })).toBe(undefined);
    expect(await changeExercise(env.DB, run, { name: 'deadlift', details: '' })).toBe(false);
    expect(await changeExercise(env.DB, run, { name: 'Mile run', details: '' })).toBe(true);
    await log('ana', deadlift, lift(200, 1));
    expect(await removeExercise(env.DB, deadlift)).toBe(false);
    expect(await removeExercise(env.DB, run)).toBe(true);
  });
});
