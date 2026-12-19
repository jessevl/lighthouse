import { describe, expect, it } from 'vitest';
import { dockState, dockViewOf, floatWidth, nearestCorner } from './dock';

describe('dockViewOf', () => {
  it('floats a video only, and the pill wins when folded', () => {
    expect(dockViewOf(true, 'float', false)).toBe('float');
    expect(dockViewOf(true, 'bar', false)).toBe('bar');
    expect(dockViewOf(false, 'float', false)).toBe('bar');
    expect(dockViewOf(true, 'float', true)).toBe('pill');
  });
});

describe('dockState', () => {
  it('writes the choice, and folding keeps the video dock as it was', () => {
    expect(dockState('float')).toEqual({ videoDock: 'float', minimised: false });
    expect(dockState('bar')).toEqual({ videoDock: 'bar', minimised: false });
    expect(dockState('pill')).toEqual({ minimised: true });
  });
});

describe('nearestCorner and floatWidth', () => {
  it('snaps to the corner of the quarter the centre is in', () => {
    expect(nearestCorner(100, 100, 1000, 800)).toBe('tl');
    expect(nearestCorner(900, 100, 1000, 800)).toBe('tr');
    expect(nearestCorner(100, 700, 1000, 800)).toBe('bl');
    expect(nearestCorner(900, 700, 1000, 800)).toBe('br');
  });
  it('is about a third of the window, between 360 and 640 px', () => {
    expect(floatWidth(1440)).toBe(490);
    expect(floatWidth(800)).toBe(360);
    expect(floatWidth(2560)).toBe(640);
    expect(floatWidth(340)).toBe(308);
  });
});
