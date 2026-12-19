/**
 * @file weekStacks.test.ts
 * @description The week's bars become sheets of paper: one per six minutes, an empty day none, today marked, letters from the date.
 */
import { describe, expect, it } from 'vitest';
import type { WeekBar } from '@/lib/reading-week';
import { SHEETS_MAX, dayLetter, weekStacks } from './weekStacks';

const bar = (key: string, minutes: number, isToday = false): WeekBar => ({ key, ms: minutes * 60_000, isToday, fraction: 0 });

describe('dayLetter', () => {
  it('is the first letter of the weekday', () => {
    expect(dayLetter('2026-10-26')).toBe('M');
    expect(dayLetter('2026-10-27')).toBe('T');
    expect(dayLetter('2026-10-29')).toBe('T');
    expect(dayLetter('2026-10-31')).toBe('S');
    expect(dayLetter('2026-11-01')).toBe('S');
  });
});

describe('weekStacks', () => {
  it('stands six minutes for a sheet, with at least one for a day that was read', () => {
    const s = weekStacks([bar('2026-10-26', 22), bar('2026-10-27', 1), bar('2026-10-28', 0), bar('2026-10-29', 61, true)]);
    expect(s.map((d) => d.sheets)).toEqual([4, 1, 0, 10]);
    expect(s.map((d) => d.today)).toEqual([false, false, false, true]);
  });

  it('caps a very long day', () => {
    expect(weekStacks([bar('2026-10-26', 600)])[0]?.sheets).toBe(SHEETS_MAX);
  });
});
