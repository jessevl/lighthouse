/**
 * @file marked-sweep.ts
 * @description The pure side of "Mark all read, made visible" (Delight vignette 2): in the Unread view the rows Mark all read marked lose their dots, slide away top to bottom 30 ms apart, and stay out of the list for the session (until the next fetch or a view change). Undo brings them back.
 * Used by: stores/entries (the sweep and its undo), components/entries/StoryList (the stagger).
 */

/** The gap between two rows leaving, top to bottom. */
export const SWEEP_STEP_MS = 30;
/** How long one row takes to slide away (entries.css). */
export const SWEEP_ROW_MS = 260;
/** Only rows in the window are drawn, so a thousand rows do not make the sweep a thirty-second one. */
export const SWEEP_MAX_ROWS = 24;

export const MARKED_ALL_READ = 'lighthouse:marked-all-read';

export interface MarkedAllReadDetail {
  ids: string[];
}

/** How long to wait before the rows leave the list for good: the last drawn row's start plus its slide. */
export function sweepDuration(count: number): number {
  return Math.min(Math.max(count, 0), SWEEP_MAX_ROWS) * SWEEP_STEP_MS + SWEEP_ROW_MS;
}

/** Whether a Mark all read clears rows out of the list: only the Unread view, where a read row has no place. */
export function sweeps(status: 'unread' | 'read' | 'all'): boolean {
  return status === 'unread';
}

/** Split the list into what stays and what was swept. */
export function sweepRows<T extends { id: string }>(entries: T[], ids: Iterable<string>): { kept: T[]; swept: T[] } {
  const gone = new Set(ids);
  const kept: T[] = [];
  const swept: T[] = [];
  for (const entry of entries) (gone.has(entry.id) ? swept : kept).push(entry);
  return { kept, swept };
}

/**
 * Put swept rows back where they were. `order` is the list as it stood before the sweep.
 * If the list changed meanwhile (a fetch brought stories the old list did not have), the rows are not put back: the fetch already shows the truth.
 */
export function restoreRows<T extends { id: string }>(current: T[], swept: T[], order: T[]): T[] | null {
  const position = new Map(order.map((entry, index) => [entry.id, index] as const));
  if (current.some((entry) => !position.has(entry.id))) return null;
  const have = new Set(current.map((entry) => entry.id));
  return [...current, ...swept.filter((entry) => !have.has(entry.id))].sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
}

/** The delay of the nth drawn row, in ms. */
export function sweepDelay(index: number): number {
  return Math.max(0, index) * SWEEP_STEP_MS;
}
