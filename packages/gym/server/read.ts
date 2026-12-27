/** Turns what someone typed into a result. */
import { z } from 'zod';
import { GRAMS, units, type Measure, type Performance } from './scoring';

/** Reads 45, 12.4, 8:32, or 1:02:03. */
export function parseTime(text: string): number | undefined {
  const match = /^(?:(?:(\d{1,2}):)?(\d{1,3}):)?(\d{1,4})(?:\.(\d{1,3}))?$/.exec(text.trim());
  if (!match) return undefined;
  const [, hours, minutes, seconds, fraction] = match;
  if (minutes && (seconds!.length !== 2 || Number(seconds) > 59)) return undefined;
  if (hours && Number(minutes) > 59) return undefined;
  const whole = Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(seconds);
  return whole * 1000 + Number((fraction ?? '').padEnd(3, '0')) || undefined;
}

const whole = (least: number, most: number, problem: string) =>
  z
    .string(problem)
    .trim()
    .regex(/^\d+$/, problem)
    .transform(Number)
    .refine(n => n >= least && n <= most, problem);

const empty = { grams: null, reps: null, rounds: null, meters: null, milliseconds: null };
type Fields = Omit<Performance, 'measure'>;

const readers: Record<Measure | 'unfinished', z.ZodType<Fields>> = {
  load: z
    .object({
      weight: z
        .string('Enter a weight.')
        .trim()
        .regex(/^\d+(\.\d+)?$/, 'Enter a weight.')
        .transform(Number)
        .refine(n => n > 0 && n <= 2000, 'Enter a weight up to 2,000.'),
      unit: z.enum(units, 'Pick pounds or kilograms.'),
      reps: whole(1, 100, 'Enter how many reps, from 1 to 100.'),
    })
    .transform(({ weight, unit, reps }) => ({ ...empty, grams: Math.round(weight * GRAMS[unit]), reps })),
  time: z
    .object({ time: z.string('Enter a time, such as 8:32.').transform(text => parseTime(text) ?? 0) })
    .refine(({ time }) => time > 0, 'Enter a time, such as 8:32.')
    .transform(({ time }) => ({ ...empty, milliseconds: time })),
  unfinished: z
    .object({ reps: whole(0, 9999, 'Enter how many reps you got through.') })
    .transform(({ reps }) => ({ ...empty, reps })),
  reps: z.object({ reps: whole(1, 9999, 'Enter how many reps.') }).transform(({ reps }) => ({ ...empty, reps })),
  rounds: z
    .object({
      rounds: whole(0, 999, 'Enter how many full rounds.'),
      reps: z.preprocess(value => value || '0', whole(0, 9999, 'Enter the extra reps, or leave them empty.')),
    })
    .refine(({ rounds, reps }) => rounds + reps > 0, 'Enter how many full rounds.')
    .transform(done => ({ ...empty, ...done })),
  distance: z
    .object({ meters: whole(1, 1_000_000, 'Enter how many meters.') })
    .transform(({ meters }) => ({ ...empty, meters })),
};

/** Reads a logged result, or says what's wrong with it. */
export function readPerformance(
  measure: Measure,
  form: Record<string, unknown>,
): { done: Performance; problem?: undefined } | { done?: undefined; problem: string } {
  const parsed = readers[measure === 'time' && form.unfinished ? 'unfinished' : measure].safeParse(form);
  return parsed.success ? { done: { measure, ...parsed.data } } : { problem: parsed.error.issues[0]!.message };
}
