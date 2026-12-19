/**
 * @file jar.test.ts
 * @description The highlight jar's slips: the cap, the colours, the order and when a slip drops.
 */
import { describe, expect, it } from 'vitest';
import { JAR_MAX, jarDrops, jarSlips } from './jar';

const hl = (color: string | null, day: number) => ({ color, created_at: `2026-10-${String(day).padStart(2, '0')}T08:00:00Z` });

describe('jarSlips', () => {
  it('has one slip in the highlight colour for each highlight, oldest first', () => {
    expect(jarSlips([hl('blue', 5), hl('pink', 2), hl('green', 9)])).toEqual(['pink', 'blue', 'green']);
  });
  it('reads older colours and falls back to yellow', () => {
    expect(jarSlips([hl(null, 1), hl('nonsense', 2)])).toEqual(['yellow', 'yellow']);
  });
  it('shows at most 60 slips and keeps the oldest ones in place', () => {
    const many = Array.from({ length: 90 }, (_, i) => hl(i < 60 ? 'blue' : 'pink', 1 + (i % 28)));
    const slips = jarSlips(many.map((h, i) => ({ ...h, created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() })));
    expect(slips).toHaveLength(JAR_MAX);
    expect(new Set(slips)).toEqual(new Set(['blue']));
  });
  it('is empty with no highlights', () => {
    expect(jarSlips(undefined)).toEqual([]);
  });
});

describe('jarDrops', () => {
  it('drops a slip when a shown jar gains one, not on the first fill or a removal', () => {
    expect(jarDrops(3, 4)).toBe(true);
    expect(jarDrops(0, 5)).toBe(false);
    expect(jarDrops(4, 3)).toBe(false);
    expect(jarDrops(4, 4)).toBe(false);
  });
});
