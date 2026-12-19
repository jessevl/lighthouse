/**
 * @file momentsBooks.test.ts
 * @description The books pictures' pure parts: where the jar's slips lie (all inside the glass, whatever the count), how far the lamp is out, and how far the handoff book has crossed.
 */
import { describe, expect, it } from 'vitest';
import { slipPlace } from './jar';
import { handoffProgress, HANDOFF_MS } from './handoff';
import { LAMP_OUT_MS, lampLevel } from './lightsOut';

describe('slipPlace', () => {
  it('keeps every slip inside the jar, from one slip to sixty', () => {
    for (const n of [1, 14, 60]) {
      for (let i = 0; i < n; i++) {
        const p = slipPlace(i, n);
        expect(Math.hypot(p.x, p.y) + 0.22).toBeLessThan(0.56);
        expect(p.z).toBeGreaterThanOrEqual(0.04);
        expect(p.z).toBeLessThan(0.8);
      }
    }
  });
  it('is the same place for the same slip', () => {
    expect(slipPlace(7, 30)).toEqual(slipPlace(7, 30));
  });
});

describe('lampLevel', () => {
  it('is lit while reading and dims over 1.6 s after the book closes', () => {
    expect(lampLevel(null, 5000, false)).toBe(1);
    expect(lampLevel(1000, 1000, false)).toBe(1);
    expect(lampLevel(1000, 1000 + LAMP_OUT_MS / 2, false)).toBeCloseTo(0.5);
    expect(lampLevel(1000, 1000 + LAMP_OUT_MS, false)).toBe(0);
  });
  it('is out at once when still', () => {
    expect(lampLevel(1000, 1000, true)).toBe(0);
  });
});

describe('handoffProgress', () => {
  it('runs 0 to 1 over 1.2 s and rests at the end when still', () => {
    expect(handoffProgress(100, 100, false)).toBe(0);
    expect(handoffProgress(100, 100 + HANDOFF_MS / 2, false)).toBeCloseTo(0.5);
    expect(handoffProgress(100, 100 + 5000, false)).toBe(1);
    expect(handoffProgress(100, 100, true)).toBe(1);
  });
});
