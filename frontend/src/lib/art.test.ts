/**
 * @file art.test.ts
 * @description Tests the width picker and the sized address.
 * Used by: vitest.
 */
import { describe, expect, it } from 'vitest';
import { artUrl, pickArtWidth } from './art';

describe('pickArtWidth', () => {
  it('rounds up to a served width and stops at the largest', () => {
    expect([1, 64, 65, 120, 129, 300, 513, 4000].map(pickArtWidth)).toEqual([64, 64, 128, 128, 256, 512, 1024, 1024]);
  });
});

describe('artUrl', () => {
  it('multiplies the drawn size by the pixel ratio (capped at 3)', () => {
    expect(artUrl('feed', 'abc', 56, 2, 'u.k')).toContain('/art/u.k/feed/abc?w=128');
    expect(artUrl('feed', 'abc', 20, 1, 'u.k')).toContain('?w=64');
    expect(artUrl('entry', 'abc', 196, 5, 'u.k')).toContain('?w=1024');
  });
  it('gives nothing without a key or with an id that is not one', () => {
    expect(artUrl('feed', 'abc', 56, 2, null)).toBeNull();
    expect(artUrl('feed', 'http://x/y', 56, 2, 'u.k')).toBeNull();
    expect(artUrl('feed', undefined, 56, 2, 'u.k')).toBeNull();
  });
});
