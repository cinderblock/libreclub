/** How results are compared and written out. Pages use it too, so nothing here belongs only on the server. */
export const measures = ['load', 'time', 'reps', 'rounds', 'distance'] as const;
export type Measure = (typeof measures)[number];

export const units = ['lb', 'kg'] as const;
export type Unit = (typeof units)[number];

export const measureNames: Record<Measure, string> = {
  load: 'Weight',
  time: 'Time',
  reps: 'Reps',
  rounds: 'Rounds and reps',
  distance: 'Distance',
};

/** What someone did. Which fields are filled in depends on the measure. */
export interface Performance {
  measure: Measure;
  grams: number | null;
  reps: number | null;
  rounds: number | null;
  meters: number | null;
  /** Missing for a timed workout they ran out of time on. Then `reps` is how far they got. */
  milliseconds: number | null;
}

export const GRAMS: Record<Unit, number> = { lb: 453.59237, kg: 1000 };

/** Past this many reps, a set says little about someone's heaviest single, so more don't raise the estimate. */
export const ESTIMATE_REPS = 12;

/** The most they could likely lift once, by Epley's formula. This is what makes a single and a set of 5 comparable. */
export const oneRepMax = (grams: number, reps: number) =>
  reps <= 1 ? grams : grams * (1 + Math.min(reps, ESTIMATE_REPS) / 30);

/** Puts anyone who ran out of time below everyone who finished. No finish takes this many milliseconds. */
const UNFINISHED = -1e12;

/** One number for comparing results of the same measure. Higher is better. */
export function score({ measure, grams, reps, rounds, meters, milliseconds }: Performance): number {
  switch (measure) {
    case 'load':
      return oneRepMax(grams!, reps!);
    case 'time':
      return milliseconds === null ? UNFINISHED + reps! : -milliseconds;
    case 'reps':
      return reps!;
    case 'rounds':
      return rounds! * 10_000 + reps!;
    case 'distance':
      return meters!;
  }
}

export function formatTime(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000);
  const rest = milliseconds % 1000;
  const fraction = rest ? `.${String(rest).padStart(3, '0').replace(/0+$/, '')}` : '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return `${hours ? `${hours}:${pad(minutes)}` : minutes}:${pad(seconds % 60)}${fraction}`;
}

/** The number alone, for filling a form back in. */
export const inUnit = (grams: number, unit: Unit) => Math.round((grams / GRAMS[unit]) * 100) / 100;

const number = (n: number) => n.toLocaleString('en-US');
const count = (n: number, one: string) => `${number(n)}\u00a0${one}${n === 1 ? '' : 's'}`;

export const formatWeight = (grams: number, unit: Unit) => `${number(inUnit(grams, unit))}\u00a0${unit}`;

/** An estimate, so no more exact than it deserves. */
export const formatEstimate = (grams: number, unit: Unit) => `${number(Math.round(grams / GRAMS[unit]))}\u00a0${unit}`;

/** What a set of several reps equals for one rep, which is how lifts are ranked. Missing when there's nothing to estimate. */
export const estimate = ({ measure, grams, reps }: Performance, unit: Unit) =>
  measure === 'load' && reps! > 1 ? `About ${formatEstimate(oneRepMax(grams!, reps!), unit)}\u00a0×\u00a01` : undefined;

/** Goes wherever `estimate` is shown. */
export const estimateNote = 'Sets of different sizes are ranked by about what they’d equal for 1 rep.';

export function format(done: Performance, unit: Unit): string {
  switch (done.measure) {
    case 'load':
      return `${formatWeight(done.grams!, unit)}\u00a0×\u00a0${done.reps}`;
    case 'time':
      return done.milliseconds === null ? `Out of time, ${count(done.reps!, 'rep')}` : formatTime(done.milliseconds);
    case 'reps':
      return count(done.reps!, 'rep');
    case 'rounds':
      return `${count(done.rounds!, 'round')}${done.reps ? ` + ${count(done.reps, 'rep')}` : ''}`;
    case 'distance':
      return `${number(done.meters!)}\u00a0m`;
  }
}
