/**
 * @file transcriptWindow.ts
 * @description Which transcript lines are in the page. A long transcript (1,600 lines) is not built whole: the lines around the one being spoken are, and spacers of the lines' estimated height stand in for the rest (the same 48 px the rows' `contain-intrinsic-size` guesses), so the scrollbar stays honest. The range only grows (scrolling toward an end adds 100 lines), and it always takes in the lit line while following and the focused search match. A short transcript is built whole.
 * Used by: TranscriptPanel.
 */

/** Lines built on each side of the lit one when the panel opens. */
export const AROUND = 60;
/** Transcripts up to this long are built whole. */
export const WHOLE = 240;
/** The estimated height of one line, as `.lh-xt-row`'s contain-intrinsic-size says. */
export const ROW_GUESS = 48;

export interface LineRange {
  lo: number;
  hi: number;
}

/** The range a panel opens with: all of a short transcript, else the lit line (or the start) with AROUND lines either side. */
export function initialRange(count: number, current: number): LineRange {
  if (count <= WHOLE) return { lo: 0, hi: count };
  const at = Math.max(0, Math.min(count - 1, current));
  return { lo: Math.max(0, at - AROUND), hi: Math.min(count, at + AROUND + 1) };
}

/** `range` grown to take in each wanted line (negative ones are ignored) with a few lines of margin; it never shrinks. */
export function growRange(range: LineRange, count: number, wanted: readonly number[]): LineRange {
  let { lo, hi } = range;
  for (const w of wanted) {
    if (w < 0 || w >= count) continue;
    lo = Math.min(lo, Math.max(0, w - 20));
    hi = Math.max(hi, Math.min(count, w + 21));
  }
  return lo === range.lo && hi === range.hi ? range : { lo, hi };
}
