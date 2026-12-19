import { describe, expect, it } from 'vitest';
import { pageCount, pageOfIndex, pageOfItem, pageRange, paginateItems, rowsPerPage } from './eink-pages';

describe('uniform pages', () => {
  it('fits whole rows only, and at least one', () => {
    expect(rowsPerPage(700, 80)).toBe(8);
    expect(rowsPerPage(720, 60)).toBe(12);
    expect(rowsPerPage(40, 80)).toBe(1);
    expect(rowsPerPage(0, 80)).toBe(1);
  });

  it('counts pages, with one for an empty list', () => {
    expect(pageCount(70, 8)).toBe(9);
    expect(pageCount(64, 8)).toBe(8);
    expect(pageCount(0, 8)).toBe(1);
  });

  it('finds the page of a row and the range of a page', () => {
    expect(pageOfIndex(0, 8)).toBe(0);
    expect(pageOfIndex(7, 8)).toBe(0);
    expect(pageOfIndex(8, 8)).toBe(1);
    expect(pageOfIndex(17, 8)).toBe(2);
    expect(pageRange(1, 8, 20)).toEqual([8, 16]);
    expect(pageRange(2, 8, 20)).toEqual([16, 20]);
    expect(pageRange(5, 8, 20)).toEqual([20, 20]);
  });
});

describe('mixed heights', () => {
  const header = { height: 44, header: true };
  const row = { height: 80 };

  it('starts a new page when the next item does not fit', () => {
    const starts = paginateItems([row, row, row, row, row], 250);
    expect(starts).toEqual([0, 3]);
  });

  it('gives the first page less room for a lead block', () => {
    expect(paginateItems([row, row, row, row], 250, 100)).toEqual([0, 1]);
  });

  it('never leaves a header alone at the foot of a page', () => {
    // 80 + 80 = 160; the header (44) and the row after it (80) need 124 more, so the header moves on.
    const starts = paginateItems([row, row, header, row, row], 250);
    expect(starts).toEqual([0, 2]);
  });

  it('takes an oversize item rather than stalling', () => {
    expect(paginateItems([{ height: 900 }, row], 300)).toEqual([0, 1]);
  });

  it('maps an item index to its page', () => {
    const starts = [0, 3, 7];
    expect(pageOfItem(starts, 0)).toBe(0);
    expect(pageOfItem(starts, 2)).toBe(0);
    expect(pageOfItem(starts, 3)).toBe(1);
    expect(pageOfItem(starts, 9)).toBe(2);
  });
});
