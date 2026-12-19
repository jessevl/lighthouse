import { describe, expect, it } from 'vitest';
import { dropTargetAt, feedInsertIndex, keyboardMove, mergeVisibleOrder, reorder } from './drag-order';

const rows = [
  { id: '1', top: 0, bottom: 100 },
  { id: '2', top: 100, bottom: 132 },
  { id: '3', top: 132, bottom: 164 },
];

describe('dropTargetAt', () => {
  it('finds the folder block under a carried feed', () => {
    expect(dropTargetAt(rows, 120, true)).toEqual({ kind: 'folder', id: '2' });
    expect(dropTargetAt(rows, 300, true)).toBeNull();
  });
  it('gives the gap for a carried folder, decided by each folder row', () => {
    expect(dropTargetAt(rows, 5, false)).toEqual({ kind: 'between-folders', index: 0 });
    expect(dropTargetAt(rows, 90, false)).toEqual({ kind: 'between-folders', index: 1 });
    expect(dropTargetAt(rows, 400, false)).toEqual({ kind: 'between-folders', index: 3 });
  });
});

describe('feedInsertIndex', () => {
  it('lands A to Z, ignoring case', () => {
    expect(feedInsertIndex(['Aeon', 'Knowable', 'Quanta'], 'harbor')).toBe(1);
    expect(feedInsertIndex(['Aeon'], 'Zed')).toBe(1);
    expect(feedInsertIndex([], 'Zed')).toBe(0);
  });
});

describe('reorder', () => {
  it('moves forward and back by gap', () => {
    expect(reorder([1, 2, 3, 4], 0, 3)).toEqual([2, 3, 1, 4]);
    expect(reorder([1, 2, 3, 4], 3, 1)).toEqual([1, 4, 2, 3]);
  });
  it('is a no-op next to itself', () => {
    expect(reorder([1, 2, 3], 1, 1)).toEqual([1, 2, 3]);
    expect(reorder([1, 2, 3], 1, 2)).toEqual([1, 2, 3]);
  });
});

describe('keyboardMove', () => {
  it('steps over hidden ids and stops at the ends', () => {
    expect(keyboardMove(['1', '2', '3'], '1', 1, new Set(['2']))).toEqual(['2', '3', '1']);
    expect(keyboardMove(['1', '2', '3'], '1', -1)).toBeNull();
    expect(keyboardMove(['1', '2', '3'], '9', 1)).toBeNull();
  });
});

describe('mergeVisibleOrder', () => {
  it('keeps a hidden folder in its slot', () => {
    expect(mergeVisibleOrder(['1', '3', '2'], ['2', '1'], new Set(['3']))).toEqual(['2', '3', '1']);
  });
});
