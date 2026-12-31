/**
 * @file grid.ts
 * @description The grid a page is set on, made from the stage's size: one column per 150 px (2 to 8) and one row per 120 px (100 px on the phone; 3 to 7). The phone's pages are one column and take only the stage's size and a key from it (phone.ts). Pure.
 * Used by: binder.ts, templates.ts, components/edition.
 */
import type { Grid } from './types';

export const MIN_COLS = 2;
export const MAX_COLS = 8;
export const MIN_ROWS = 3;
export const MAX_ROWS = 7;
const COL_PX = 150;
const ROW_PX = 120;
const ROW_PX_PHONE = 100;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The grid for a stage of `width` x `height` pixels. The gap is 14 px (10 px on the phone). The inset around the grid is the page box's own padding, so `width` and `height` are the content box. */
export function gridFor(width: number, height: number, opts: { phone?: boolean } = {}): Grid {
  const cols = clamp(Math.floor(width / COL_PX), MIN_COLS, MAX_COLS);
  const rows = clamp(Math.floor(height / (opts.phone ? ROW_PX_PHONE : ROW_PX)), MIN_ROWS, MAX_ROWS);
  const gap = opts.phone ? 10 : 14;
  return {
    cols,
    rows,
    cellW: Math.max(0, (width - gap * (cols - 1)) / cols),
    cellH: Math.max(0, (height - gap * (rows - 1)) / rows),
    gap,
    phone: !!opts.phone,
    width,
    height,
    key: `${cols}x${rows}`,
  };
}

/** A grid of exactly `cols` x `rows` cells on a stage made to suit (for tests and previews). */
export function gridOf(cols: number, rows: number, opts: { phone?: boolean } = {}): Grid {
  return gridFor(cols * COL_PX + 4, rows * (opts.phone ? ROW_PX_PHONE : ROW_PX) + 4, opts);
}

/** The pixel size of a block of cells, gaps included. */
export function spanPx(grid: Grid, colSpan: number, rowSpan: number): { w: number; h: number } {
  return {
    w: grid.cellW * colSpan + grid.gap * (colSpan - 1),
    h: grid.cellH * rowSpan + grid.gap * (rowSpan - 1),
  };
}
