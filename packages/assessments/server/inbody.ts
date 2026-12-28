/** Reads the QR code on an InBody 380's printed sheet, in the browser. InBody never hears about it. */
import type { Values } from './measures';

export interface Sheet {
  /** When the test was, by the scale's clock: YYYYMMDDHHMMSS. */
  taken: string;
  localDate: string;
  /** The end of the ID that the person typed into the scale. The whole one is often a phone number. */
  idEnd: string;
  values: Required<Values>;
}

export type Read = { sheet: Sheet; problem?: undefined } | { sheet?: undefined; problem: string };

const NOT_IT = 'That’s a different QR code. Use the one on the right side of an InBody sheet.';
const UNKNOWN = 'We can’t read this InBody sheet. For now, only sheets from an InBody 380 work.';

const LENGTH = 403;
const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by;

/** InBody doesn't publish the layout. This is where a printed sheet's numbers were found. */
export function readSheet(text: string): Read {
  const url = URL.canParse(text) ? new URL(text) : null;
  const code = url?.hostname === 'qrcode.inbody.com' && url.searchParams.get('IBData');
  if (!code) return { problem: NOT_IT };
  const at = (start: number) => {
    const digits = code.slice(start, start + 4);
    return /^\d{4}$/.test(digits) ? Number(digits) : NaN;
  };
  // In tenths of a kilogram.
  const [cellWater, otherWater, dryLean, fat] = [at(95), at(99), at(103), at(107)];
  const [lean, weight, muscle] = [at(139), at(151), at(171)];
  // In tenths of a percent.
  const [percentFat, percentMuscle] = [at(204), at(388)];
  // In tenths of a square centimeter.
  const visceralArea = at(360);
  // These depend on each other, so a sheet with another layout doesn't pass for this one. NaN is never near anything.
  const fits =
    code.startsWith('380') &&
    code.length === LENGTH &&
    weight > 0 &&
    near(cellWater + otherWater + dryLean, lean, 2) &&
    near(lean + fat, weight, 2) &&
    near((fat / weight) * 1000, percentFat, 5) &&
    near((muscle / weight) * 1000, percentMuscle, 5) &&
    visceralArea >= 0;
  const taken = code.slice(54, 68);
  const [, year, month, day] = /^(\d{4})(\d\d)(\d\d)([01]\d|2[0-3])[0-5]\d[0-5]\d$/.exec(taken) ?? [];
  if (!fits || !year) return { problem: UNKNOWN };
  return {
    sheet: {
      taken,
      localDate: `${year}-${month}-${day}`,
      idEnd: code.slice(17, 45).replace(/!+$/, '').slice(-4),
      values: {
        weight: weight * 100,
        muscle: muscle * 100,
        fat: percentFat / 10,
        // The sheet prints a level instead: this area in tens.
        visceral: Math.max(1, Math.floor(visceralArea / 100)),
      },
    },
  };
}
