/**
 * @file away.test.ts
 * @description "While you were away": offered after three days away, kept across a reload until opened, then gone.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AWAY_MS, awayFrom, markAwayHandled, resetAway } from './away';

const DAY = 24 * 3_600_000;

beforeEach(() => {
  localStorage.clear();
  resetAway();
});

describe('awayFrom', () => {
  it('offers nothing on the first start, nor after a short absence', () => {
    expect(awayFrom(1_000)).toBeNull();
    resetAway();
    expect(awayFrom(1_000 + 2 * DAY)).toBeNull();
  });

  it('offers the absence after three days, across a reload, until the digest was opened', () => {
    awayFrom(1_000);
    resetAway();
    expect(awayFrom(1_000 + AWAY_MS)).toBe(1_000);
    resetAway();
    expect(awayFrom(1_000 + AWAY_MS + 60_000)).toBe(1_000);
    markAwayHandled();
    expect(awayFrom(1_000 + AWAY_MS + 61_000)).toBeNull();
    resetAway();
    expect(awayFrom(1_000 + AWAY_MS + 120_000)).toBeNull();
  });
});
