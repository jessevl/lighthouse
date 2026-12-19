import { describe, expect, it } from 'vitest';
import { diffCounters } from './useNewCounts';

const c = (unreads: Record<string, number>) => ({ unreads, reads: {} });
const folders = [
  { id: '1', feedIds: ['10', '11'] },
  { id: '2', feedIds: ['20'] },
];

describe('diffCounters', () => {
  it('skips the first load', () => {
    expect(diffCounters(null, c({ 10: 5 }), folders)).toEqual({});
  });
  it('sums gains per folder', () => {
    expect(diffCounters(c({ 10: 1, 11: 2, 20: 4 }), c({ 10: 4, 11: 5, 20: 4 }), folders)).toEqual({ 1: 6 });
  });
  it('ignores drops and new feeds count from zero', () => {
    expect(diffCounters(c({ 10: 5, 20: 3 }), c({ 10: 2, 20: 7, 11: 1 }), folders)).toEqual({ 1: 1, 2: 4 });
  });
});
