/**
 * @file drag-order.ts
 * @description The pure rules behind drag to organize: which target a pointer height means, where a feed lands in a folder (A to Z), and how a list of ids is re-ordered by a drop or by ⌥↑/⌥↓.
 * Used by: useDragOrganize, panes.
 */

export interface DragRow {
  id: string;
  top: number;
  bottom: number;
}

export type DropTarget = { kind: 'folder'; id: string } | { kind: 'between-folders'; index: number };

/** The height of a folder's own row; a folder that is open is taller, and its gaps are decided by this part only. */
const HEAD_HEIGHT = 32;

/**
 * What a pointer at height `y` means over a column of folder blocks (the folder row plus its open feeds).
 * With `allowFolder` (a feed is carried) a block is a target and anything else is no target (null).
 * Without it (a folder is carried) the answer is the gap between folders, as the index the folder would take.
 */
export function dropTargetAt(rows: DragRow[], y: number, allowFolder: boolean): DropTarget | null {
  if (allowFolder) {
    const hit = rows.find((row) => y >= row.top && y <= row.bottom);
    return hit ? { kind: 'folder', id: hit.id } : null;
  }
  const index = rows.filter((row) => y > row.top + Math.min(row.bottom - row.top, HEAD_HEIGHT) / 2).length;
  return { kind: 'between-folders', index };
}

const byTitle = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

/** Where `title` lands among feed titles that are already A to Z. */
export function feedInsertIndex(titles: string[], title: string): number {
  const at = titles.findIndex((t) => byTitle(t, title) > 0);
  return at < 0 ? titles.length : at;
}

/** Take the item at `from` and put it in the gap `to` (0 to length, counted before it is taken out). */
export function reorder<T>(items: T[], from: number, to: number): T[] {
  if (from < 0 || from >= items.length) return items;
  const gap = to > from ? to - 1 : to;
  if (gap === from) return items;
  const next = items.filter((_, i) => i !== from);
  next.splice(Math.max(0, Math.min(gap, next.length)), 0, items[from]);
  return next;
}

/** ⌥↑/⌥↓: one step, over the ids in `skip`. Null when it cannot move. */
export function keyboardMove(ids: string[], id: string, delta: -1 | 1, skip: ReadonlySet<string> = new Set()): string[] | null {
  const from = ids.indexOf(id);
  if (from < 0) return null;
  let to = from + delta;
  while (to >= 0 && to < ids.length && skip.has(ids[to])) to += delta;
  if (to < 0 || to >= ids.length) return null;
  const next = ids.filter((x) => x !== id);
  next.splice(to, 0, id);
  return next;
}

/** The full folder order after the visible folders were re-ordered: hidden folders keep their slots. */
export function mergeVisibleOrder(all: string[], visibleNext: string[], hidden: ReadonlySet<string>): string[] {
  let k = 0;
  return all.map((id) => (hidden.has(id) ? id : (visibleNext[k++] ?? id)));
}
