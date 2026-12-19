import { describe, expect, it } from 'vitest';
import { endsAt, stillIndex, stillUrl } from './ambient';

describe('stillIndex', () => {
  it('follows the playhead through the three stills', () => {
    expect(stillIndex(0, 600)).toBe(1);
    expect(stillIndex(224, 600)).toBe(1);
    expect(stillIndex(226, 600)).toBe(2);
    expect(stillIndex(374, 600)).toBe(2);
    expect(stillIndex(376, 600)).toBe(3);
    expect(stillIndex(900, 600)).toBe(3);
  });
  it('starts at the first without a length', () => {
    expect(stillIndex(50, 0)).toBe(1);
    expect(stillIndex(50, NaN)).toBe(1);
  });
});

describe('stillUrl', () => {
  it('points at YouTube’s stills', () => {
    expect(stillUrl('abcdefghijk', 2)).toBe('https://i.ytimg.com/vi/abcdefghijk/hq2.jpg');
  });
  it('refuses what is not a video id', () => {
    expect(stillUrl(null, 1)).toBeNull();
    expect(stillUrl('a/../b', 1)).toBeNull();
  });
});

describe('endsAt', () => {
  const now = 1_000_000;
  it('counts what is left at the speed it plays', () => {
    expect(endsAt(600, 300, 1, now)).toBe(now + 300_000);
    expect(endsAt(600, 300, 1.5, now)).toBe(now + 200_000);
  });
  it('knows nothing without a length', () => {
    expect(endsAt(0, 10, 1, now)).toBeNull();
  });
});
