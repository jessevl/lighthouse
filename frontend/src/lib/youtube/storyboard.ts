/**
 * @file storyboard.ts
 * @description Finding a moment in a video's storyboard (GET /youtube/:id/storyboard): which sheet, and where on it,
 * as a CSS background, so a frame can be shown without reading any pixels. A level is sheets of cols × rows frames,
 * one every interval_ms; the last sheet holds only what is left and YouTube crops it to those frames (8 frames of a
 * 10-wide grid is a sheet 8 wide and 1 high), so its grid is worked out from the count.
 * Used by: components/watch (VideoAmbient, Scrubber through useStoryboard).
 */
import type { StoryboardLevel } from '@/types/api';

export interface StoryFrame {
  /** The frame's number in the level. */
  index: number;
  sheet: string;
  col: number;
  row: number;
  /** The sheet's own grid (smaller for a cropped last sheet). */
  cols: number;
  rows: number;
}

/** The smallest level at least `minWidth` wide, else the largest; null without levels. */
export function levelFor(levels: readonly StoryboardLevel[] | null | undefined, minWidth: number): StoryboardLevel | null {
  if (!levels?.length) return null;
  const sorted = [...levels].sort((a, b) => a.width - b.width);
  return sorted.find((l) => l.width >= minWidth) ?? sorted[sorted.length - 1];
}

const usable = (level: StoryboardLevel | null): level is StoryboardLevel => !!level && level.interval_ms > 0 && level.count >= 1 && level.cols >= 1 && level.rows >= 1;

/** The number of the frame showing second `sec`; -1 when the level has nothing to show. */
export function frameIndexAt(level: StoryboardLevel | null, sec: number): number {
  if (!usable(level)) return -1;
  return Math.max(0, Math.min(level.count - 1, Math.floor((Math.max(0, sec) * 1000) / level.interval_ms)));
}

/** Frame number `index`: its sheet and its place there; null when there is no such frame. */
export function frameOf(level: StoryboardLevel | null, index: number): StoryFrame | null {
  if (!usable(level) || index < 0 || index >= level.count) return null;
  const perSheet = level.cols * level.rows;
  const s = Math.floor(index / perSheet);
  const sheet = level.sheets[s];
  if (!sheet) return null;
  const onSheet = Math.min(perSheet, level.count - s * perSheet);
  const within = index - s * perSheet;
  return {
    index,
    sheet,
    col: within % level.cols,
    row: Math.floor(within / level.cols),
    cols: Math.min(level.cols, onSheet),
    rows: Math.ceil(onSheet / level.cols),
  };
}

/** The frame showing second `sec`; null when the level has nothing to show. */
export function frameAt(level: StoryboardLevel | null, sec: number): StoryFrame | null {
  return frameOf(level, frameIndexAt(level, sec));
}

const at = (i: number, n: number) => (n > 1 ? (i / (n - 1)) * 100 : 0);

/** The frame as a background: the sheet scaled so one frame fills the box, moved to the frame. */
export function frameStyle(f: StoryFrame): { backgroundImage: string; backgroundSize: string; backgroundPosition: string } {
  return {
    backgroundImage: `url("${f.sheet.replace(/["\\\n]/g, '')}")`,
    backgroundSize: `${f.cols * 100}% ${f.rows * 100}%`,
    backgroundPosition: `${at(f.col, f.cols)}% ${at(f.row, f.rows)}%`,
  };
}
