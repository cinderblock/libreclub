/** What can be measured, and how it's written out. Pages use it too, so nothing here belongs only on the server. */
export const units = ['lb', 'kg'] as const;
export type Unit = (typeof units)[number];

const GRAMS: Record<Unit, number> = { lb: 453.59237, kg: 1000 };

/**
 * In the order they're shown. A `mass` is kept in grams, and the others as they are. A chart is at least `least` tall,
 * so an ordinary day-to-day difference doesn't look like a big change.
 */
export const measures = {
  weight: { label: 'Weight', kind: 'mass', most: 1000, least: 2500 },
  muscle: { label: 'Muscle', kind: 'mass', most: 1000, least: 1000 },
  fat: { label: 'Body fat', kind: 'percent', most: 80, least: 3 },
  visceral: { label: 'Visceral fat level', kind: 'level', most: 60, least: 2 },
} as const;
export type Measure = keyof typeof measures;
export const measureKeys = Object.keys(measures) as Measure[];

/** Whatever was measured that day, which may be only some of it. */
export type Values = Partial<Record<Measure, number>>;

const isMass = (measure: Measure) => measures[measure].kind === 'mass';

/** From the number someone typed to the one that's kept. */
export const toStored = (measure: Measure, typed: number, unit: Unit) =>
  isMass(measure) ? Math.round(typed * GRAMS[unit]) : typed;

const oneDecimal = (n: number) => Math.round(n * 10) / 10;

/** The other way around, for reading or for filling in a form. */
export const toTyped = (measure: Measure, stored: number, unit: Unit) =>
  oneDecimal(isMass(measure) ? stored / GRAMS[unit] : stored);

const suffix = (measure: Measure, unit: Unit) =>
  isMass(measure) ? `\u00a0${unit}` : measures[measure].kind === 'percent' ? '%' : '';

export const format = (measure: Measure, stored: number, unit: Unit) =>
  `${toTyped(measure, stored, unit)}${suffix(measure, unit)}`;

/** Such as "+2.5 lb". A change in a percentage is in points, so it isn't mistaken for a share of what it was. */
export function formatChange(measure: Measure, from: number, to: number, unit: Unit) {
  // From the rounded numbers, so it matches the ones on the page.
  const change = oneDecimal(toTyped(measure, to, unit) - toTyped(measure, from, unit));
  if (change === 0) return 'No change';
  const size = Math.abs(change);
  const after =
    measures[measure].kind === 'percent' ? `\u00a0${size === 1 ? 'point' : 'points'}` : suffix(measure, unit);
  return `${change > 0 ? '+' : '−'}${size}${after}`;
}
