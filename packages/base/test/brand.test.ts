import { describe, expect, it } from 'vitest';
import { brandColors, brandShades, contrast, textOn } from '../app/brand';

const picks = ['#000000', '#ffffff', '#ffff00', '#00ff00', '#0000ff', '#808080', '#767676', '#087f5b', '#f8bbd0'];

describe('brand colors', () => {
  it('measures contrast the way WCAG does', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it.each(picks)('keeps text readable when a club picks %s', pick => {
    expect(brandShades(pick)[9]).toBe(pick);
    expect(contrast(textOn(pick), pick)).toBeGreaterThanOrEqual(4.5);
    const { light, dark } = brandColors(pick);
    expect(contrast(light['--mantine-color-anchor'], '#ffffff')).toBeGreaterThanOrEqual(4.5);
    for (const background of ['#242424', '#2e2e2e']) {
      expect(contrast(dark['--mantine-color-anchor'], background)).toBeGreaterThanOrEqual(4.5);
    }
    for (const colors of [light, dark]) {
      const text = colors['--mantine-color-brand-light-color'];
      expect(contrast(text, colors['--mantine-color-brand-light'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(text, colors['--mantine-color-brand-light-hover'])).toBeGreaterThanOrEqual(4.5);
    }
  });
});
