/**
 * @file hues.test.ts
 * @description Tests the default hue of an id (the hue table itself is Frameer's and tested there).
 */
import { describe, expect, it } from 'vitest';
import { HUE_NAMES } from '@frameer/lib/hues';
import { defaultHue } from './hues';

describe('defaultHue', () => {
  it('gives an id a stable default hue', () => {
    expect(defaultHue('abc123def456ghi')).toBe(defaultHue('abc123def456ghi'));
    expect(HUE_NAMES).toContain(defaultHue('abc123def456ghi'));
    const spread = new Set(Array.from({ length: 60 }, (_, i) => defaultHue(`id${i}x`)));
    expect(spread.size).toBeGreaterThan(5);
  });
});
