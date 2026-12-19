import { describe, expect, it } from 'vitest';
import type { StoryboardLevel } from '@/types/api';
import { frameAt, frameStyle, levelFor } from './storyboard';

const small: StoryboardLevel = { width: 80, height: 45, count: 108, cols: 10, rows: 10, interval_ms: 2000, sheets: ['s0', 's1'] };
const big: StoryboardLevel = { width: 160, height: 90, count: 108, cols: 5, rows: 5, interval_ms: 2000, sheets: ['b0', 'b1', 'b2', 'b3', 'b4'] };

describe('levelFor', () => {
  it('takes the smallest wide enough, else the largest', () => {
    expect(levelFor([big, small], 60)).toBe(small);
    expect(levelFor([small, big], 120)).toBe(big);
    expect(levelFor([small, big], 400)).toBe(big);
    expect(levelFor([], 60)).toBeNull();
    expect(levelFor(undefined, 60)).toBeNull();
  });
});

describe('frameAt', () => {
  it('finds the sheet and the place on it', () => {
    expect(frameAt(small, 0)).toEqual({ index: 0, sheet: 's0', col: 0, row: 0, cols: 10, rows: 10 });
    expect(frameAt(small, 47)).toMatchObject({ index: 23, sheet: 's0', col: 3, row: 2 });
    expect(frameAt(big, 61)).toMatchObject({ index: 30, sheet: 'b1', col: 0, row: 1, cols: 5, rows: 5 });
  });
  it('knows the last sheet is cropped to what is left', () => {
    // 8 frames left: 8 × 1 on a 10-wide grid, 5 × 2 on a 5-wide one.
    expect(frameAt(small, 210)).toMatchObject({ index: 105, sheet: 's1', col: 5, row: 0, cols: 8, rows: 1 });
    expect(frameAt(big, 214)).toMatchObject({ index: 107, sheet: 'b4', col: 2, row: 1, cols: 5, rows: 2 });
  });
  it('stays inside the video', () => {
    expect(frameAt(small, 9999)?.index).toBe(107);
    expect(frameAt(small, -5)?.index).toBe(0);
  });
  it('shows nothing without a usable level', () => {
    expect(frameAt(null, 10)).toBeNull();
    expect(frameAt({ ...small, interval_ms: 0 }, 10)).toBeNull();
    expect(frameAt({ ...small, sheets: [] }, 10)).toBeNull();
  });
});

describe('frameStyle', () => {
  it('scales the sheet to one frame and moves to it', () => {
    expect(frameStyle({ index: 23, sheet: 'https://i.ytimg.com/sb/x/M0.jpg', col: 3, row: 2, cols: 10, rows: 10 })).toEqual({
      backgroundImage: 'url("https://i.ytimg.com/sb/x/M0.jpg")',
      backgroundSize: '1000% 1000%',
      backgroundPosition: `${(3 / 9) * 100}% ${(2 / 9) * 100}%`,
    });
    expect(frameStyle({ index: 0, sheet: 'a', col: 0, row: 0, cols: 1, rows: 1 }).backgroundPosition).toBe('0% 0%');
  });
});
