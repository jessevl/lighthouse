import { describe, expect, it } from 'vitest';
import { isLightsOut, parseClock } from './lights-out';

describe('lights out', () => {
  it('parses a clock time', () => {
    expect(parseClock('23:00')).toBe(23 * 60);
    expect(parseClock('7:05')).toBe(7 * 60 + 5);
    expect(parseClock('24:00')).toBeNull();
    expect(parseClock(null)).toBeNull();
  });

  it('runs from the set time until 05:00, across midnight', () => {
    expect(isLightsOut(new Date(2026, 0, 1, 22, 59), '23:00')).toBe(false);
    expect(isLightsOut(new Date(2026, 0, 1, 23, 0), '23:00')).toBe(true);
    expect(isLightsOut(new Date(2026, 0, 2, 4, 59), '23:00')).toBe(true);
    expect(isLightsOut(new Date(2026, 0, 2, 5, 0), '23:00')).toBe(false);
    expect(isLightsOut(new Date(2026, 0, 2, 2, 0), '01:00')).toBe(true);
    expect(isLightsOut(new Date(2026, 0, 2, 2, 0), null)).toBe(false);
  });
});
