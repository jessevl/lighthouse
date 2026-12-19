/**
 * @file transcriptWindow.test.ts
 * @description The transcript's built range: whole when short, around the lit line when long, growing to take in the lit line and a match, never shrinking.
 */
import { describe, expect, it } from 'vitest';
import { growRange, initialRange, AROUND, WHOLE } from './transcriptWindow';

describe('initialRange', () => {
  it('builds a short transcript whole', () => {
    expect(initialRange(WHOLE, 100)).toEqual({ lo: 0, hi: WHOLE });
  });
  it('builds the lines around the lit one of a long transcript', () => {
    expect(initialRange(1600, 800)).toEqual({ lo: 800 - AROUND, hi: 800 + AROUND + 1 });
  });
  it('starts at the top when nothing is lit and stops at the end', () => {
    expect(initialRange(1600, -1)).toEqual({ lo: 0, hi: AROUND + 1 });
    expect(initialRange(1600, 1599)).toEqual({ lo: 1599 - AROUND, hi: 1600 });
  });
});

describe('growRange', () => {
  const r = { lo: 700, hi: 900 };
  it('keeps the same object when the wanted lines are already in', () => {
    expect(growRange(r, 1600, [800, -1])).toBe(r);
  });
  it('grows to a line outside, with margin, and never shrinks', () => {
    expect(growRange(r, 1600, [1000])).toEqual({ lo: 700, hi: 1021 });
    expect(growRange(r, 1600, [100])).toEqual({ lo: 80, hi: 900 });
  });
});
