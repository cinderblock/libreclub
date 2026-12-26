/** Turns the one color a club picks into colors that stay readable everywhere, however pale or dark it is. */

type Rgb = [number, number, number];

const parse = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)) as Rgb;

/** `share` is how much of `to` ends up in the result, from 0 to 1. */
export function mix(from: string, to: string, share: number): string {
  const target = parse(to);
  const channels = parse(from).map((value, i) => Math.round(value + (target[i]! - value) * share));
  return `#${channels.map(value => value.toString(16).padStart(2, '0')).join('')}`;
}

function luminance(hex: string) {
  const [r, g, b] = parse(hex).map(value => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast, from 1 to 21. Text needs 4.5. */
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

const WHITE = '#ffffff';
const BLACK = '#000000';
/** Mantine's page and card backgrounds in dark mode. */
const DARK_PAGE = '#242424';
const DARK_CARD = '#2e2e2e';

export const textOn = (background: string) =>
  contrast(BLACK, background) > contrast(WHITE, background) ? BLACK : WHITE;

/** The color itself if it can be read on this background, or else the closest one that can. */
export function readableOn(background: string, color: string): string {
  const away = textOn(background);
  for (let share = 0; share < 1; share += 0.02) {
    const candidate = mix(color, away, share);
    if (contrast(candidate, background) >= 4.6) return candidate;
  }
  return away;
}

/** Mantine wants ten shades. Only the last, the color as picked, fills buttons. */
export const brandShades = (brand: string) =>
  Array.from({ length: 10 }, (_, i) => mix(WHITE, brand, 0.1 * (i + 1))) as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];

function scheme(brand: string, page: string, card: string, tint: number) {
  const light = mix(card, brand, tint);
  const lightHover = mix(card, brand, tint + 0.05);
  const text = readableOn(card, brand);
  return {
    '--mantine-color-anchor': text,
    '--mantine-color-brand-text': text,
    '--mantine-color-brand-outline': text,
    '--mantine-color-brand-outline-hover': mix(page, brand, 0.05),
    '--mantine-color-brand-light': light,
    '--mantine-color-brand-light-hover': lightHover,
    '--mantine-color-brand-light-color': readableOn(lightHover, brand),
  };
}

export const brandColors = (brand: string) => ({
  light: scheme(brand, WHITE, WHITE, 0.1),
  dark: scheme(brand, DARK_PAGE, DARK_CARD, 0.15),
});
