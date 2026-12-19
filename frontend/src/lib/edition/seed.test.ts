import { describe, expect, it } from 'vitest';
import { rng, seedOf } from './seed';

describe('seedOf', () => {
  it('is stable for a date', () => {
    expect(seedOf('2026-10-26')).toBe(seedOf('2026-10-26'));
  });
  it('differs between dates', () => {
    expect(seedOf('2026-10-26')).not.toBe(seedOf('2026-10-27'));
  });
  it('is an unsigned 32 bit integer', () => {
    const s = seedOf('2026-10-26');
    expect(Number.isInteger(s)).toBe(true);
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThan(2 ** 32);
  });
});

describe('rng', () => {
  it('repeats for a seed', () => {
    const a = rng(42);
    const b = rng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
  it('stays in [0, 1) and differs between seeds', () => {
    const a = rng(1);
    const b = rng(2);
    for (let i = 0; i < 200; i++) {
      const v = a();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(rng(1)()).not.toBe(b());
  });
});
