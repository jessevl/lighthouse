import { describe, expect, it } from 'vitest';
import { gridFor, gridOf, spanPx } from './grid';

describe('gridFor', () => {
  it('gives one column per 150 px and one row per 120 px', () => {
    const g = gridFor(1054, 724);
    expect([g.cols, g.rows, g.key]).toEqual([7, 6, '7x6']);
  });
  it('clamps columns to 2..8 and rows to 3..7', () => {
    expect(gridFor(100, 100)).toMatchObject({ cols: 2, rows: 3 });
    expect(gridFor(5000, 5000)).toMatchObject({ cols: 8, rows: 7 });
  });
  it('uses a 14 px gap, or 10 px on the phone', () => {
    expect(gridFor(900, 600).gap).toBe(14);
    expect(gridFor(390, 700, { phone: true }).gap).toBe(10);
  });
  it('makes cells that add up to the stage', () => {
    const g = gridFor(1000, 700);
    expect(g.cellW * g.cols + g.gap * (g.cols - 1)).toBeCloseTo(1000);
    expect(g.cellH * g.rows + g.gap * (g.rows - 1)).toBeCloseTo(700);
  });
  it('gives a phone fewer cells than a desktop', () => {
    const phone = gridFor(390, 700, { phone: true });
    const desk = gridFor(1280, 760);
    expect(phone.cols * phone.rows).toBeLessThan(desk.cols * desk.rows);
  });
});

describe('gridOf and spanPx', () => {
  it('builds the reference grids', () => {
    for (const [c, r] of [[7, 6], [6, 4], [4, 6], [2, 5]]) expect(gridOf(c, r).key).toBe(`${c}x${r}`);
  });
  it('measures a block of cells with its gaps', () => {
    const g = gridOf(4, 4);
    const { w, h } = spanPx(g, 2, 3);
    expect(w).toBeCloseTo(g.cellW * 2 + g.gap);
    expect(h).toBeCloseTo(g.cellH * 3 + g.gap * 2);
  });
});
