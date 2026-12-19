import { describe, expect, it } from 'vitest';
import { ACTION_PX, READ_FOLLOW_PX, REVEAL_PX, decideSwipe, followOffset, lockAxis } from './swipe';

const W = 360;

describe('lockAxis', () => {
  it('waits for 10px of movement', () => {
    expect(lockAxis(8, 0)).toBeNull();
    expect(lockAxis(0, 9)).toBeNull();
  });
  it('locks horizontal only when dx beats 1.5 dy', () => {
    expect(lockAxis(20, 5)).toBe('h');
    expect(lockAxis(12, 8)).toBeNull();
    expect(lockAxis(20, 16)).toBe('v');
    expect(lockAxis(-30, 10)).toBe('h');
  });
  it('locks vertical for a scroll', () => {
    expect(lockAxis(4, 24)).toBe('v');
  });
});

describe('decideSwipe', () => {
  it('right past half the row marks read', () => {
    expect(decideSwipe({ dx: 200, dy: 4, velocity: 0.1, width: W })).toBe('read');
  });
  it('a short, slow right swipe does nothing', () => {
    expect(decideSwipe({ dx: 90, dy: 4, velocity: 0.2, width: W })).toBe('none');
  });
  it('a fast right fling marks read', () => {
    expect(decideSwipe({ dx: 70, dy: 2, velocity: 0.9, width: W })).toBe('read');
  });
  it('left past a half action reveals Star and Later', () => {
    expect(decideSwipe({ dx: -60, dy: 3, velocity: -0.1, width: W })).toBe('reveal-left');
    expect(decideSwipe({ dx: -20, dy: 3, velocity: -0.1, width: W })).toBe('none');
    expect(decideSwipe({ dx: -45, dy: 3, velocity: -0.8, width: W })).toBe('reveal-left');
  });
  it('a mostly vertical gesture is never a swipe', () => {
    expect(decideSwipe({ dx: 200, dy: 160, velocity: 1, width: W })).toBe('none');
  });
});

describe('followOffset', () => {
  it('follows the finger to the right up to 110px', () => {
    expect(followOffset(60, 0)).toBe(60);
    expect(followOffset(300, 0)).toBe(READ_FOLLOW_PX);
  });
  it('opens to the left and holds a little past the actions', () => {
    expect(followOffset(-100, 0)).toBe(-100);
    expect(followOffset(-400, 0)).toBe(-REVEAL_PX - 24);
    expect(ACTION_PX).toBe(72);
  });
  it('starts from the open position', () => {
    expect(followOffset(40, -REVEAL_PX)).toBe(-REVEAL_PX + 40);
  });
});
