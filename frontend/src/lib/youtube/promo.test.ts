/**
 * @file promo.test.ts
 * @description How long the paid-promotion cover holds: none without a notice, the notice's length plus the measured extra with one, the default hold when unknown.
 */
import { describe, expect, it } from 'vitest';
import { promoCoverSeconds, PROMO_EXTRA_S, TITLE_CARD_S, UNKNOWN_PROMO_S } from './promo';

describe('promoCoverSeconds', () => {
  it('holds nothing for a video without the notice', () => {
    expect(promoCoverSeconds(0)).toBe(0);
  });
  it('holds the notice for its length plus the measured extra', () => {
    expect(promoCoverSeconds(10000)).toBe(10 + PROMO_EXTRA_S);
  });
  it('falls back to the default hold when the page could not be read', () => {
    expect(promoCoverSeconds(null)).toBe(UNKNOWN_PROMO_S);
  });
  it('lifts the title card cover first', () => {
    expect(TITLE_CARD_S).toBeLessThan(promoCoverSeconds(10000));
  });
});
