import { describe, expect, it } from 'vitest';
import { edgeSpeed, gapAt, moveTo } from './useRowReorder';

describe('row reorder maths', () => {
  it('moves an id to a gap among the others', () => {
    expect(moveTo(['1', '2', '3', '4'], '4', 0)).toEqual(['4', '1', '2', '3']);
    expect(moveTo(['1', '2', '3', '4'], '1', 3)).toEqual(['2', '3', '4', '1']);
    expect(moveTo(['1', '2', '3'], '2', 1)).toEqual(['1', '2', '3']);
  });
  it('finds the gap under the pointer', () => {
    expect(gapAt([10, 30, 50], 5)).toBe(0);
    expect(gapAt([10, 30, 50], 35)).toBe(2);
    expect(gapAt([10, 30, 50], 99)).toBe(3);
  });
});

describe('edge auto-scroll', () => {
  it('is still in the middle and speeds up toward an edge', () => {
    expect(edgeSpeed(400, 0, 800)).toBe(0);
    expect(edgeSpeed(60, 0, 800)).toBeLessThan(0);
    expect(edgeSpeed(10, 0, 800)).toBeLessThan(edgeSpeed(50, 0, 800));
    expect(edgeSpeed(800, 0, 800)).toBe(18);
    expect(edgeSpeed(-20, 0, 800)).toBe(-18);
  });
});
