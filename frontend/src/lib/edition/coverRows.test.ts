import { describe, expect, it } from 'vitest';
import { coverRows, headlinesOf, MAX_LINES, MORE_H, rowHeight } from './coverRows';
import type { SectionSummary } from './types';

const section = (i: number, n: number): SectionSummary => ({
  id: `s${i}`,
  kind: 'folder',
  title: `Section ${i}`,
  folderId: String(i),
  count: n + 1,
  left: n + 1,
  bestTitle: n ? 'H0' : '',
  headlines: Array.from({ length: Math.min(n, 3) }, (_, k) => `H${k}`),
  firstPage: 1,
  pages: 1,
});

const total = (r: ReturnType<typeof coverRows>) => r.rows.reduce((n, x) => n + rowHeight(x.lines), 0) + (r.more ? MORE_H : 0);

describe('coverRows', () => {
  it('gives three sections up to three headlines each when there is room', () => {
    const r = coverRows([section(0, 5), section(1, 5), section(2, 5)], 3 * rowHeight(3));
    expect(r.more).toBe(0);
    expect(r.rows.map((x) => x.lines)).toEqual([3, 3, 3]);
  });

  it('hands spare height out one line at a time, from the top', () => {
    const r = coverRows([section(0, 5), section(1, 5), section(2, 5)], 3 * rowHeight(1) + 2 * (rowHeight(2) - rowHeight(1)));
    expect(r.rows.map((x) => x.lines)).toEqual([2, 2, 1]);
  });

  it('lets headlines wrap to two lines when every headline shows and height is spare', () => {
    const sections = [section(0, 5), section(1, 5), section(2, 5)];
    const none = coverRows(sections, 3 * rowHeight(3));
    expect(none.rows.map((x) => x.wrap)).toEqual([false, false, false]);
    const some = coverRows(sections, 3 * rowHeight(3) + 3 * 18 + 10);
    expect(some.rows.map((x) => x.wrap)).toEqual([true, false, false]);
    const all = coverRows(sections, 3 * rowHeight(3) + 9 * 18);
    expect(all.rows.map((x) => x.wrap)).toEqual([true, true, true]);
    // Not while a section is left out, or a row can still get more lines.
    expect(coverRows(Array.from({ length: 6 }, (_, i) => section(i, 5)), 3 * rowHeight(3)).rows.some((x) => x.wrap)).toBe(false);
    expect(coverRows([section(0, 5), section(1, 5)], rowHeight(3) + rowHeight(2) + 40).rows.some((x) => x.wrap)).toBe(false);
  });

  it('never gives a section more headlines than it has, and none when it only has the lead', () => {
    const r = coverRows([section(0, 1), section(1, 0)], 1000);
    expect(r.rows.map((x) => x.lines)).toEqual([1, 0]);
    expect(headlinesOf(section(0, 9))).toHaveLength(MAX_LINES);
  });

  it('keeps room for the "N more sections" row when sections are left out', () => {
    const sections = Array.from({ length: 6 }, (_, i) => section(i, 4));
    const room = 3 * rowHeight(1) + MORE_H;
    const r = coverRows(sections, room);
    expect(r.rows).toHaveLength(3);
    expect(r.more).toBe(3);
    expect(total(r)).toBeLessThanOrEqual(room);
  });

  it('always shows one section, and fits its rows in the room whenever it can', () => {
    expect(coverRows([section(0, 4), section(1, 4)], 10).rows).toHaveLength(1);
    for (const room of [120, 200, 280, 400, 560]) {
      const r = coverRows(Array.from({ length: 5 }, (_, i) => section(i, 4)), room);
      expect(total(r)).toBeLessThanOrEqual(room);
    }
  });

  it('lists names alone when one headline and the more row do not fit (a short phone)', () => {
    const room = rowHeight(0) + MORE_H + 7;
    const r = coverRows(Array.from({ length: 6 }, (_, i) => section(i, 3)), room);
    expect(r.rows).toEqual([expect.objectContaining({ lines: 0 })]);
    expect(r.more).toBe(5);
    expect(total(r)).toBeLessThanOrEqual(room);
  });

  it('shows every section with no more row when they all fit', () => {
    const r = coverRows([section(0, 2), section(1, 2), section(2, 2)], 3 * rowHeight(1));
    expect(r.rows).toHaveLength(3);
    expect(r.more).toBe(0);
  });
});
