import { describe, expect, it } from 'vitest';
import { parseTime, readPerformance } from '../server/read';
import { format, formatTime, score, type Measure } from '../server/scoring';

const read = (measure: Measure, form: Record<string, string>) => {
  const { done, problem } = readPerformance(measure, form);
  if (!done) throw new Error(problem);
  return done;
};
const lift = (weight: string, reps: string, unit = 'lb') => read('load', { weight, reps, unit });

describe('scoring', () => {
  it('compares a max single with a top set', () => {
    // 300 for 5 is worth about 350 once.
    expect(score(lift('300', '5'))).toBeGreaterThan(score(lift('345', '1')));
    expect(score(lift('300', '5'))).toBeLessThan(score(lift('355', '1')));
    expect(score(lift('315', '1'))).toBe(lift('315', '1').grams);
  });

  it('doesn’t let a very long set stand for a huge single', () => {
    expect(score(lift('95', '50'))).toBe(score(lift('95', '12')));
  });

  it('compares pounds with kilograms, and gives back what was typed', () => {
    expect(score(lift('100', '1', 'kg'))).toBeGreaterThan(score(lift('220', '1')));
    expect(score(lift('100', '1', 'kg'))).toBeLessThan(score(lift('221', '1')));
    for (const weight of ['2.5', '45', '133.25', '225', '402.5'])
      expect(format(lift(weight, '1'), 'lb')).toBe(`${weight}\u00a0lb\u00a0×\u00a01`);
  });

  it('ranks a faster time higher, and running out of time below any finish', () => {
    const slow = score(read('time', { time: '59:59' }));
    expect(score(read('time', { time: '8:32' }))).toBeGreaterThan(slow);
    const cut = (reps: string) => score(read('time', { unfinished: 'on', reps }));
    expect(cut('9999')).toBeLessThan(slow);
    expect(cut('80')).toBeGreaterThan(cut('79'));
  });

  it('counts a full round above any number of extra reps', () => {
    const rounds = (rounds: string, reps: string) => score(read('rounds', { rounds, reps }));
    expect(rounds('7', '')).toBeGreaterThan(rounds('6', '300'));
    expect(rounds('7', '3')).toBeGreaterThan(rounds('7', ''));
  });

  it('reads and writes times', () => {
    const times = { '45': 45_000, '12.4': 12_400, '8:32': 512_000, '1:02:03': 3_723_000, '75:00': 4_500_000 };
    for (const [text, milliseconds] of Object.entries(times)) expect(parseTime(text)).toBe(milliseconds);
    for (const text of ['', '0', '8:5', '8:75', '1:75:00', 'fast', '-5', '1:2:3:4'])
      expect(parseTime(text)).toBe(undefined);
    expect(formatTime(12_400)).toBe('0:12.4');
    expect(formatTime(512_000)).toBe('8:32');
    expect(formatTime(3_723_050)).toBe('1:02:03.05');
  });

  it('says what’s wrong with a bad entry', () => {
    expect(readPerformance('load', { weight: '', reps: '5', unit: 'lb' }).problem).toBe('Enter a weight.');
    expect(readPerformance('load', { weight: '100', reps: '0', unit: 'lb' }).problem).toContain('1 to 100');
    expect(readPerformance('time', { time: '8.32.1' }).problem).toContain('8:32');
    expect(readPerformance('time', { unfinished: 'on', reps: '' }).problem).toContain('got through');
    expect(readPerformance('rounds', { rounds: '0', reps: '' }).problem).toContain('full rounds');
    expect(readPerformance('distance', { meters: '1e9' }).problem).toContain('meters');
  });
});
