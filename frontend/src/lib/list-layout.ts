/**
 * @file list-layout.ts
 * @description The fixed geometry of the list layout: row heights per density, and a tiny windowing model. Every row has the same height and every group header another, so the offsets are plain sums and the list can render only what is on screen.
 * Pure. Used by: components/entries/EntryList.
 */
import type { Density } from '@/stores/settings';

/** Comfortable rows are 80 px (74 on the phone), Compact rows 54 px (60 on the phone: a touch target), so a 1440x900 list shows ten of them, Roomy rows 96 px (90 on the phone) with two excerpt lines. */
export function rowHeight(density: Density, phone: boolean): number {
  if (density === 'compact') return phone ? 60 : 54;
  if (density === 'roomy') return phone ? 90 : 96;
  return phone ? 74 : 80;
}

/** The pane's rows follow the density: 32 px, 28 px when compact, 34 px when roomy. */
export function paneRowHeight(density: Density): number {
  if (density === 'compact') return 28;
  return density === 'roomy' ? 34 : 32;
}

/** Excerpt lines of the Cards layout: Compact 2, Comfortable 3, Roomy 5. */
export function excerptLines(density: Density): number {
  if (density === 'compact') return 2;
  return density === 'roomy' ? 5 : 3;
}

/** Height of a group header (kicker plus sub-label, with the space above it). */
export const GROUP_HEADER_HEIGHT = 44;
/** The gap under the last row of the list, before the load-more trigger. */
export const LIST_TAIL = 8;

export interface ListGroup<T> {
  key: string;
  label?: string;
  sub?: string;
  items: T[];
}

export type ListItem<T> =
  | { kind: 'header'; key: string; label: string; sub?: string; top: number; height: number }
  | { kind: 'row'; key: string; item: T; first: boolean; last: boolean; top: number; height: number };

export interface ListModel<T> {
  items: ListItem<T>[];
  height: number;
}

/** Lays the groups out top to bottom. A group with no label has no header. */
export function layoutList<T extends { id: string }>(groups: ListGroup<T>[], rowH: number, headerH = GROUP_HEADER_HEIGHT): ListModel<T> {
  const items: ListItem<T>[] = [];
  let top = 0;
  for (const group of groups) {
    if (group.items.length === 0) continue;
    if (group.label) {
      items.push({ kind: 'header', key: `h-${group.key}`, label: group.label, sub: group.sub, top, height: headerH });
      top += headerH;
    }
    group.items.forEach((item, i) => {
      items.push({ kind: 'row', key: `r-${item.id}`, item, first: i === 0, last: i === group.items.length - 1, top, height: rowH });
      top += rowH;
    });
  }
  return { items, height: top };
}

/** Indices [start, end) of the items that touch the window, widened by `overscan` px on both sides. */
export function visibleRange<T>(model: ListModel<T>, scrollTop: number, viewport: number, overscan = 400): [number, number] {
  const { items } = model;
  if (items.length === 0) return [0, 0];
  const from = scrollTop - overscan;
  const to = scrollTop + viewport + overscan;
  // First item whose bottom edge is below `from`.
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].top + items[mid].height <= from) lo = mid + 1;
    else hi = mid;
  }
  const start = lo;
  let end = start;
  while (end < items.length && items[end].top < to) end++;
  return [start, end];
}

/** The scroll position that brings an item into view with `pad` px to spare, or null when it already is. */
export function scrollToReveal(item: { top: number; height: number }, scrollTop: number, viewport: number, pad = 8): number | null {
  if (item.top - pad < scrollTop) return Math.max(0, item.top - pad);
  if (item.top + item.height + pad > scrollTop + viewport) return item.top + item.height + pad - viewport;
  return null;
}
