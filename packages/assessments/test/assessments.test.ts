import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import demoSite from '../../base/demo';
import { resetDemo } from '../../base/server/demo';
import { addMembers, NOW } from '../../base/test/helpers';
import {
  addAssessment,
  assessmentsOf,
  changeAssessment,
  everyone,
  readEntry,
  removeAssessment,
  removeOwn,
  usualUnit,
} from '../server/assessments';
import { readSheet } from '../server/inbody';
import { format, formatChange, toTyped } from '../server/measures';
import { sheetLink } from './sheet';

const TODAY = '2026-06-10';
const typed = (fields: object) => readEntry({ date: TODAY, unit: 'lb', note: '', ...fields }, TODAY);

describe('reading what was typed', () => {
  it('keeps weights in grams, and gives back the same number', () => {
    const { values } = typed({ weight: '171.4', muscle: '', fat: '21.8' }).entry!;
    expect(values).toEqual({ weight: 77746, fat: 21.8 });
    expect(toTyped('weight', values.weight!, 'lb')).toBe(171.4);
    expect(format('weight', values.weight!, 'kg')).toBe('77.7\u00a0kg');
  });

  it('says what’s wrong', () => {
    expect(typed({}).problem).toMatch(/at least one number/);
    expect(typed({ note: 'Good hips.' }).entry?.values).toEqual({});
    expect(typed({ weight: 'heavy' }).problem).toMatch(/^Weight/);
    expect(typed({ fat: '-3' }).problem).toMatch(/^Body fat/);
    expect(typed({ weight: '70', muscle: '150' }).problem).toMatch(/^Muscle/);
    expect(typed({ weight: '70', date: '2026-06-11' }).problem).toMatch(/earlier day/);
  });

  it('writes a change so it can’t be misread', () => {
    expect(formatChange('fat', 28.7, 21.8, 'lb')).toBe('−6.9\u00a0points');
    expect(formatChange('weight', 80_000, 81_000, 'kg')).toBe('+1\u00a0kg');
    expect(formatChange('visceral', 7, 7, 'kg')).toBe('No change');
  });
});

describe('an InBody sheet', () => {
  it('is read from its QR code', () => {
    expect(readSheet(sheetLink()).sheet).toEqual({
      taken: '20260609173005',
      localDate: '2026-06-09',
      idEnd: '0100',
      values: { weight: 80_000, muscle: 36_200, fat: 20, visceral: 7 },
    });
  });

  it('is refused if it isn’t one we know, or its numbers don’t add up', () => {
    expect(readSheet('hello').problem).toMatch(/different QR code/);
    expect(readSheet('https://example.com?IBData=380').problem).toMatch(/different QR code/);
    expect(readSheet(sheetLink({ model: '580H-83' })).problem).toMatch(/only sheets from an InBody 380/);
    expect(readSheet(sheetLink({ weight: '0900' })).problem).toMatch(/can’t read/);
    expect(readSheet(sheetLink({ taken: 'yesterday-noon' })).problem).toMatch(/can’t read/);
    expect(readSheet(`${sheetLink()}0`).problem).toMatch(/can’t read/);
  });

  it('is kept once, whoever scans it, and a member can only remove their own', async () => {
    await addMembers('ana', 'ben', 'coach');
    const scan = '20260609173005';
    const entry = typed({ weight: '176.4', scan }).entry!;
    expect(entry.scan).toBe(scan);
    expect(typed({ weight: '176.4', scan: 'today' }).problem).toBeTruthy();
    const mine = (await addAssessment(env.DB, 'ana', 'ana', entry))!;
    expect(mine).toBeGreaterThan(0);
    expect(await addAssessment(env.DB, 'ana', 'coach', entry)).toBe(null);
    // Two people can be tested on two scales at once.
    expect(await addAssessment(env.DB, 'ben', 'coach', entry)).toBeGreaterThan(0);
    const typedIn = (await addAssessment(env.DB, 'ana', 'coach', typed({ weight: '176' }).entry!))!;
    expect((await assessmentsOf(env.DB, 'ana')).map(({ id, own }) => [id, own])).toEqual([
      [typedIn, false],
      [mine, true],
    ]);
    await removeOwn(env.DB, 'ana', typedIn);
    await removeOwn(env.DB, 'ben', mine);
    expect(await assessmentsOf(env.DB, 'ana')).toHaveLength(2);
    await removeOwn(env.DB, 'ana', mine);
    expect(await assessmentsOf(env.DB, 'ana')).toHaveLength(1);
  });
});

it('keeps each member’s apart, newest first', async () => {
  await addMembers('ana', 'ben', 'coach');
  const add = (who: string, localDate: string, unit: 'lb' | 'kg' = 'lb') =>
    addAssessment(env.DB, who, 'coach', { localDate, unit, note: '', values: { weight: 70_000 } });
  expect(await usualUnit(env.DB)).toBe('lb');
  const older = (await add('ana', '2026-05-01'))!;
  await add('ana', TODAY);
  await add('ana', '2026-04-01', 'kg');
  expect(await add('nobody', TODAY)).toBe(null);
  const dates = async (who: string) => (await assessmentsOf(env.DB, who)).map(row => row.localDate);
  expect(await dates('ana')).toEqual([TODAY, '2026-05-01', '2026-04-01']);
  expect(await dates('ben')).toEqual([]);
  expect(await usualUnit(env.DB)).toBe('kg');
  expect((await everyone(env.DB)).map(({ id, last }) => [id, last])).toEqual([
    ['ana', TODAY],
    ['ben', null],
    ['coach', null],
  ]);

  // Someone else's page can't reach it.
  const entry = { localDate: '2026-05-02', unit: 'lb', note: 'Moved', values: {} } as const;
  expect(await changeAssessment(env.DB, 'ben', older, entry)).toBe(false);
  await removeAssessment(env.DB, 'ben', older);
  expect(await dates('ana')).toHaveLength(3);
  expect(await changeAssessment(env.DB, 'ana', older, entry)).toBe(true);
  expect(await dates('ana')).toContain('2026-05-02');
  await removeAssessment(env.DB, 'ana', older);
  expect(await dates('ana')).toHaveLength(2);
});

it('fills a demo with a member who has been at it for a while', async () => {
  const club = { ...demoSite.club, timeZone: 'America/Los_Angeles', demo: true };
  await resetDemo(env.DB, club, NOW);
  await resetDemo(env.DB, club, NOW);
  const mine = await assessmentsOf(env.DB, 'demo-member');
  expect(mine).toHaveLength(6);
  expect(mine[0]).toMatchObject({ host: 'Casey Lind', localDate: '2026-05-27' });
  expect(mine[0]!.values.fat).toBe(21.8);
});
