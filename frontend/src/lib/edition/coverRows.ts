/**
 * @file coverRows.ts
 * @description How many sections and how many headlines per section the Cover's "In today's edition" block shows. Each row is the section's name plus 1 to 3 of its next headlines, one line each; the rows together fill the block's height with content, not padding. When every section already shows all its headlines and height is still spare, rows (from the top) let their headlines wrap to two lines instead of leaving air. When not all sections fit, the last row is "N more sections". Pure.
 * Used by: components/edition/templates/Cover.tsx.
 */
import type { SectionSummary } from './types';

/** Heights in px of what a row is made of; they match `.ed-row` in components/edition/pages.css (padding 2 x 6, name line 16, gap 4, border 1, headline lines 18 with a 5 px gap). */
export const ROW_BASE = 33;
export const HEADLINE_H = 18;
export const HEADLINE_GAP = 5;
/** The "N more sections" row. */
export const MORE_H = 40;
/** The most headlines a row shows. */
export const MAX_LINES = 3;

/** The height of a row with `lines` headlines. */
export const rowHeight = (lines: number): number => ROW_BASE + (lines > 0 ? lines * HEADLINE_H + (lines - 1) * HEADLINE_GAP + 4 : 0);

export interface CoverRows {
  /** The sections shown, in order, each with the number of headlines it gets (0 when it has none). */
  rows: { summary: SectionSummary; lines: number; /** The row's headlines may take two lines each (spare height, nothing left out). */ wrap: boolean }[];
  /** Sections left for the "N more" row; 0 when all are shown. */
  more: number;
}

/** The headlines a section can offer: its first stories, read ones included (never the cover's lead), up to MAX_LINES. */
export const headlinesOf = (s: SectionSummary): string[] => (s.headlines ?? (s.bestTitle ? [s.bestTitle] : [])).slice(0, MAX_LINES);

/**
 * Chooses the rows for a block with `room` px for them. Every row gets one headline first (so each section shows something), then the spare height is handed out one line at a time, round-robin from the top, up to 3 each. At least one section always shows; when even one row with a headline and the "more" row do not fit, the rows carry names only.
 */
export function coverRows(sections: readonly SectionSummary[], room: number): CoverRows {
  const have = sections.map((s) => headlinesOf(s).length);
  const pick = (first: number) => {
    const base = (i: number) => rowHeight(Math.min(first, have[i]));
    let shown = 0;
    let used = 0;
    for (let i = 0; i < sections.length; i += 1) {
      const reserve = i + 1 < sections.length ? MORE_H : 0;
      if (used + base(i) + reserve > room && shown > 0) break;
      used += base(i);
      shown += 1;
    }
    return { shown, used, fits: used + (shown < sections.length ? MORE_H : 0) <= room };
  };
  // One headline per row first; in a block too short for even one such row and "N more sections" (a short phone),
  // the rows are the sections' names alone rather than a headline cut in half by the block's edge.
  let first = 1;
  let chosen = pick(first);
  if (!chosen.fits) {
    const bare = pick(0);
    if (bare.fits) {
      first = 0;
      chosen = bare;
    }
  }
  const { shown, used } = chosen;
  const more = sections.length - shown;
  const rows = sections.slice(0, shown).map((summary, i) => ({ summary, lines: Math.min(first, have[i]), wrap: false }));
  let free = room - used - (more > 0 ? MORE_H : 0);
  let grew = true;
  while (grew) {
    grew = false;
    for (let i = 0; i < rows.length; i += 1) {
      const next = rows[i].lines + 1;
      if (next > Math.min(MAX_LINES, have[i])) continue;
      const cost = rowHeight(next) - rowHeight(rows[i].lines);
      if (cost > free) continue;
      rows[i].lines = next;
      free -= cost;
      grew = true;
    }
  }
  // Nothing left out and every headline shown: spend what is left on second lines, from the top.
  if (more === 0 && rows.every((r, i) => r.lines === Math.min(MAX_LINES, have[i]))) {
    for (const r of rows) {
      const cost = r.lines * HEADLINE_H;
      if (r.lines > 0 && cost <= free) {
        r.wrap = true;
        free -= cost;
      }
    }
  }
  return { rows, more };
}
