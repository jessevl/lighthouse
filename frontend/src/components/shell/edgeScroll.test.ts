import { describe, expect, it } from 'vitest';
import { edgeScrollStep } from './useDragOrganize';

describe('edgeScrollStep', () => {
  it('is 0 away from the edges', () => {
    expect(edgeScrollStep(300, 100, 700)).toBe(0);
  });
  it('scrolls up near the top and faster the closer to it', () => {
    expect(edgeScrollStep(140, 100, 700)).toBeLessThan(0);
    expect(edgeScrollStep(100, 100, 700)).toBeLessThan(edgeScrollStep(140, 100, 700));
  });
  it('scrolls down near the bottom, capped', () => {
    expect(edgeScrollStep(690, 100, 700)).toBeGreaterThan(0);
    expect(edgeScrollStep(900, 100, 700)).toBe(14);
  });
});
