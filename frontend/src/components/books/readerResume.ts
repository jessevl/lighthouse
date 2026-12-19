/**
 * @file readerResume.ts
 * @description Where the EPUB reader opens a book, and when it may save a position. A saved position is a CFI, a
 * percentage, or both; a book with only a percentage (another client, an older save) resumes by percentage once the
 * book's locations exist (`locations.cfiFromPercentage`). Until the saved position is on screen the reader saves
 * nothing, so the start page it renders first never overwrites a percentage with 0.
 * Used by: EPUBReader.
 */

export interface SavedPosition {
  cfi?: string | null;
  percentage?: number | null;
  chapter?: string | null;
  updated_at?: string | null;
}

export type ResumePlan =
  /** Display the CFI right away. */
  | { kind: 'cfi'; cfi: string; percentage: number; chapter: string }
  /** Display the start, then jump to the percentage when locations are ready. */
  | { kind: 'percentage'; percentage: number; chapter: string }
  /** Nothing saved: the start of the book. */
  | { kind: 'start' };

const pct = (p: SavedPosition | null | undefined) => {
  const value = p?.percentage ?? 0;
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;
};

/** A position worth resuming: a CFI, or a percentage past the start. */
export function hasPosition(p: SavedPosition | null | undefined): p is SavedPosition {
  return Boolean(p?.cfi) || pct(p) > 0;
}

/**
 * This device's position against the server's. Whichever is further ahead wins: timestamps are unreliable (the
 * server stamps its copy 1.5 s or more after the client, so a stale server page can look newer). The 2% gap absorbs
 * rounding differences between location generations; within it this device wins.
 */
export function chooseInitialProgress(local: SavedPosition | null, remote: SavedPosition | null): SavedPosition | null {
  if (!hasPosition(local)) return hasPosition(remote) ? remote : local;
  if (!hasPosition(remote)) return local;
  return pct(remote) - pct(local) > 0.02 ? remote : local;
}

/** How to open at a saved position: by its CFI when it has one, else by its percentage, else at the start. */
export function planResume(position: SavedPosition | null): ResumePlan {
  const chapter = position?.chapter || '';
  if (position?.cfi) return { kind: 'cfi', cfi: position.cfi, percentage: pct(position), chapter };
  if (pct(position) > 0) return { kind: 'percentage', percentage: pct(position), chapter };
  return { kind: 'start' };
}

/** A position is saved only after the saved one is on screen, and never while a layout restore is in flight. */
export function canSaveProgress(restored: boolean, restoreInFlight: boolean): boolean {
  return restored && !restoreInFlight;
}

/** A percentage-only position is displayed once the book's locations exist, so the cover never flashes up first. */
export function waitsForLocations(plan: ResumePlan): boolean {
  return plan.kind === 'percentage';
}

/** The loading line: names the place a saved position opens at ("Opening at 30%"). */
export function openingLabel(percentage: number): string {
  return percentage > 0 ? `Opening at ${Math.round(percentage * 100)}%` : 'Loading book...';
}

/** How long a book may stay on "Opening at 30%" before it counts as stalled (a damaged file never shows its first page). */
export const OPEN_TIMEOUT_MS = 30_000;

export const STALLED_OPEN_MESSAGE = 'This book could not be opened. The file may be damaged.';
