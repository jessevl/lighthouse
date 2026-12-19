import { describe, expect, it } from 'vitest';
import { COMMIT_PX, rowSwipeOutcome } from './useRowSwipe';

describe('the Up next row swipe', () => {
  it('plays next to the right and removes to the left, past the distance', () => {
    expect(rowSwipeOutcome(COMMIT_PX, 0)).toBe('next');
    expect(rowSwipeOutcome(-COMMIT_PX, 0)).toBe('remove');
  });
  it('lets a short slow swipe spring back and a quick fling commit', () => {
    expect(rowSwipeOutcome(50, 0.1)).toBeNull();
    expect(rowSwipeOutcome(-50, -0.1)).toBeNull();
    expect(rowSwipeOutcome(60, 0.9)).toBe('next');
    expect(rowSwipeOutcome(-60, -0.9)).toBe('remove');
    expect(rowSwipeOutcome(20, 0.9)).toBeNull();
  });
});
