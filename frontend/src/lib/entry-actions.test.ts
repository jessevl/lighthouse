/**
 * @file entry-actions.test.ts
 * @description Which rows lie above and below a row.
 */
import { describe, expect, it } from 'vitest';
import { idsAbove, idsBelow } from './entry-actions';

describe('idsAbove and idsBelow', () => {
  const order = ['a', 'b', 'c', 'd'];
  it('split the list around a row', () => {
    expect(idsAbove(order, 'c')).toEqual(['a', 'b']);
    expect(idsBelow(order, 'c')).toEqual(['d']);
  });
  it('give nothing at the ends or for an unknown row', () => {
    expect(idsAbove(order, 'a')).toEqual([]);
    expect(idsBelow(order, 'd')).toEqual([]);
    expect(idsBelow(order, 'x')).toEqual([]);
  });
});
