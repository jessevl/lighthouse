/**
 * @file season.test.ts
 * @description The season follows the month, turned half a year in the southern hemisphere's time zones.
 */
import { describe, expect, it } from 'vitest';
import { isSouthern, seasonFor } from './season';

const on = (month: number) => new Date(2026, month, 15, 12);

describe('seasonFor', () => {
  it('is the northern season in a northern zone', () => {
    expect(seasonFor(on(0), 'Europe/Amsterdam')).toBe('winter');
    expect(seasonFor(on(3), 'Europe/Amsterdam')).toBe('spring');
    expect(seasonFor(on(6), 'America/New_York')).toBe('summer');
    expect(seasonFor(on(9), 'Asia/Tokyo')).toBe('autumn');
  });

  it('is turned half a year in the south', () => {
    expect(seasonFor(on(9), 'Pacific/Auckland')).toBe('spring');
    expect(seasonFor(on(0), 'Australia/Sydney')).toBe('summer');
    expect(seasonFor(on(6), 'America/Santiago')).toBe('winter');
    expect(seasonFor(on(3), 'Africa/Johannesburg')).toBe('autumn');
  });

  it('treats an unknown or empty zone as northern', () => {
    expect(seasonFor(on(9), '')).toBe('autumn');
    expect(isSouthern('UTC')).toBe(false);
    expect(isSouthern('America/Argentina/Buenos_Aires')).toBe(true);
  });
});
