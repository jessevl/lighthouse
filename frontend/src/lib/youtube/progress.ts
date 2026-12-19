/**
 * @file progress.ts
 * @description How far a video has been watched, as one pure rule shared by every tile and row: not started, started (a bar, time left) or watched (95 % or more, or played by hand). Under 2 % counts as not started so a stray open leaves no bar.
 * Used by: VideoTile, VideoRow, the search results.
 */
import type { Entry } from '@/types/api';

/** How much of a video counts as watched for the bar and "left". */
export const WATCHED_FRACTION = 0.95;
const STARTED_FRACTION = 0.02;

export type WatchState = 'unwatched' | 'started' | 'watched';

export interface WatchProgress {
  state: WatchState;
  /** 0 to 1; the bar's width. */
  fraction: number;
  /** Seconds left, when started and the length is known. */
  leftSeconds: number;
}

export function watchProgress(entry: Pick<Entry, 'progress' | 'duration' | 'media_state'>): WatchProgress {
  const fraction = Math.max(0, Math.min(1, entry.progress?.fraction ?? 0));
  if (entry.media_state === 'played' || fraction >= WATCHED_FRACTION) return { state: 'watched', fraction: 1, leftSeconds: 0 };
  if (fraction > STARTED_FRACTION) {
    const length = entry.duration ?? entry.progress?.duration ?? 0;
    return { state: 'started', fraction, leftSeconds: length ? Math.max(0, length * (1 - fraction)) : 0 };
  }
  return { state: 'unwatched', fraction: 0, leftSeconds: 0 };
}
