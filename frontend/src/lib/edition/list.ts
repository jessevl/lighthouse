/**
 * @file list.ts
 * @description The phone's list (a Briefing, or a mostly text section's Opener under its band): how many lines fill a page, and the size their headlines and excerpts take. Lines are counted by their headlines' estimated wrap, so a page is full whatever the titles' lengths; a section's stories are shared evenly between its list pages, so its last page is never a few lines on an empty page; and the lines then grow (excerpt lines first, then the headline size, one size for the whole list) until they fill the page. Pure.
 * Used by: templates.ts, components/edition/templates/PhoneList, Band.
 */
import { DEK_LINE_HEIGHT, wrapLines } from './fit';
import { spanPx } from './grid';
import type { Grid } from './types';

/** The phone's section band (templates/Band): its height in px. */
export const SECTION_BAND_PX = 60;
/** A line's padding (8 + 8), hairline, meta line (11.5 px at 1.3), the gap under the headline and 4 px of slack for the estimate (pages.css .ed-list .ed-item). */
export const LIST_ITEM_CHROME = 40;
/** The headline's leading and its sizes: 14.5 px at the least, up to 18 px when the list has room. */
export const LIST_TITLE_LH = 1.22;
export const LIST_TITLE_MIN = 14.5;
export const LIST_TITLE_MAX = 18;
/** The most lines a list headline takes. */
export const LIST_TITLE_LINES = 3;
/** The excerpt's size, the most lines it takes and the gap above it. */
export const LIST_DEK_PX = 13;
export const LIST_DEK_LINES = 2;
const LIST_DEK_GAP = 4;
/** The list's border, the line's side padding, the number column and its gap: what the headline's width loses to them. */
const LIST_INSET = 2 + 24 + 16 + 10;
/** The strip kept free at the list's foot for the "Next" pill (components/edition NEXT_ROOM_PX). */
export const LIST_FOOT = 32;

/** The width a list headline wraps in. */
export const listTextWidth = (grid: Grid): number => spanPx(grid, grid.cols, 1).w - LIST_INSET;

/** The headline's lines at `px`. */
export const listTitleLines = (title: string, widthPx: number, px: number): number => Math.max(1, Math.min(LIST_TITLE_LINES, wrapLines(title.trim(), widthPx, px)));

/** One line's estimated height with its headline at `px` and `dek` lines of excerpt. */
export const listItemPx = (title: string, widthPx: number, px: number, dek = 0): number =>
  LIST_ITEM_CHROME + listTitleLines(title, widthPx, px) * px * LIST_TITLE_LH + (dek > 0 ? LIST_DEK_GAP + dek * LIST_DEK_PX * DEK_LINE_HEIGHT : 0);

/** The list's height: the whole page, or the page under a band (a small section's band row, or the Opener's band), less the Next pill's strip. */
export function listHeight(grid: Grid, banded: boolean): number {
  const page = grid.rows * grid.cellH + (grid.rows - 1) * grid.gap;
  return page - (banded ? SECTION_BAND_PX + grid.gap : 0) - LIST_FOOT;
}

/** How many of `titles`, in order, fit a list `heightPx` tall at the smallest headline size (at least one, at most `max`). */
export function listFits(grid: Grid, titles: readonly string[], heightPx: number, max: number): number {
  const w = listTextWidth(grid);
  let used = 0;
  let n = 0;
  for (const title of titles) {
    if (n >= max) break;
    const h = listItemPx(title, w, LIST_TITLE_MIN);
    if (n > 0 && used + h > heightPx) break;
    used += h;
    n += 1;
  }
  return n;
}

/** How many of a section's `total` remaining stories a page takes when one holds `fit`: the same number on each of its pages, so the last is as full as the others. */
export function evenTake(fit: number, total: number): number {
  if (fit < 1) return Math.min(total, 1);
  if (total <= fit) return total;
  return Math.ceil(total / Math.ceil(total / fit));
}

export interface ListStyle {
  /** The headline size, one for the whole list. */
  titlePx: number;
  /** The excerpt lines each line with an excerpt takes. */
  dekLines: number;
}

/** How a list of these lines fills `heightPx`: as many excerpt lines as fit at the smallest headline size, then the largest headline size that still fits. */
export function listStyle(grid: Grid, items: readonly { title: string; excerpt: string }[], heightPx: number): ListStyle {
  const w = listTextWidth(grid);
  const total = (px: number, dek: number) => items.reduce((sum, it) => sum + listItemPx(it.title, w, px, it.excerpt.trim() ? dek : 0), 0);
  let dekLines = 0;
  for (let d = LIST_DEK_LINES; d > 0; d--) {
    if (total(LIST_TITLE_MIN, d) <= heightPx) {
      dekLines = d;
      break;
    }
  }
  for (let px = LIST_TITLE_MAX; px > LIST_TITLE_MIN; px -= 0.5) {
    if (total(px, dekLines) <= heightPx) return { titlePx: px, dekLines };
  }
  return { titlePx: LIST_TITLE_MIN, dekLines };
}
