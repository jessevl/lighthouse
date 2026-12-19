/**
 * @file grid.ts
 * @description The guide grid's pure layout: the window it shows (from the half hour before now, a few hours on),
 * the half-hour marks along the top, and each programme as a block at its time, as wide as it runs, cut at the
 * window's edges (and said to be cut, so the block can show that it began earlier or goes on later).
 * Used by: components/tv/TvGuideGrid.
 */
import type { TvProgramme } from '@/types/api';

export const HALF_HOUR = 30 * 60_000;

/** The window's start: the half hour now falls in (13:47 → 13:30). */
export function gridStart(now: number): number {
  const d = new Date(now);
  d.setMinutes(d.getMinutes() < 30 ? 0 : 30, 0, 0);
  return d.getTime();
}

/** The half-hour marks from `from` up to (not including) `to`. */
export function ticksOf(from: number, to: number): number[] {
  const out: number[] = [];
  for (let t = from; t < to; t += HALF_HOUR) out.push(t);
  return out;
}

export interface Block {
  p: TvProgramme;
  /** From the window's start, and the width, in px. */
  left: number;
  width: number;
  /** It began before the window, or goes on after it. */
  cutStart: boolean;
  cutEnd: boolean;
}

/** The programmes that show in the window [from, to), placed at `pxPerMin`. */
export function blocksOf(list: readonly TvProgramme[] | undefined, from: number, to: number, pxPerMin: number): Block[] {
  if (!list) return [];
  const out: Block[] = [];
  for (const p of list) {
    if (p.stop <= from || p.start >= to) continue;
    const start = Math.max(p.start, from);
    const stop = Math.min(p.stop, to);
    out.push({ p, left: ((start - from) / 60_000) * pxPerMin, width: ((stop - start) / 60_000) * pxPerMin, cutStart: p.start < from, cutEnd: p.stop > to });
  }
  return out;
}

/** Where `at` falls in the window, in px (for the line marking now). */
export const offsetOf = (at: number, from: number, pxPerMin: number): number => ((at - from) / 60_000) * pxPerMin;
