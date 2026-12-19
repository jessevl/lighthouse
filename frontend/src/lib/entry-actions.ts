/**
 * @file entry-actions.ts
 * @description Pure helpers behind the story menus and the selection pill: which rows lie above a row, and what a bulk Read later or read action has to touch.
 * Used by: EntryContextMenu, SelectionPill.
 */
import type { Entry } from '@/types/api';

/** The ids of every row above `id` in the order the list shows them (not `id` itself). Unknown ids give []. */
export function idsAbove(orderedIds: readonly string[], id: string): string[] {
  const index = orderedIds.indexOf(id);
  return index <= 0 ? [] : orderedIds.slice(0, index);
}

/** The ids of every row below `id` in the order the list shows them (not `id` itself). Unknown ids give []. */
export function idsBelow(orderedIds: readonly string[], id: string): string[] {
  const index = orderedIds.indexOf(id);
  return index < 0 ? [] : orderedIds.slice(index + 1);
}

/** The ids of `ids` whose story is unread, looked up in `entries`. */
export function unreadIdsOf(entries: readonly Entry[], ids: Iterable<string>): string[] {
  const wanted = new Set(ids);
  return entries.filter((e) => wanted.has(e.id) && e.status === 'unread').map((e) => e.id);
}

/**
 * What a bulk Read later does: if every picked story is kept it removes them all, otherwise it keeps the ones that are not kept yet.
 * `kept` is the set of kept ids (the Read later store). Returns the stories to set (for `setMany`) and the direction.
 */
export function readLaterPlan(entries: readonly Entry[], ids: Iterable<string>, kept: ReadonlySet<string>): { targets: Entry[]; keeping: boolean } {
  const wanted = new Set(ids);
  const picked = entries.filter((e) => wanted.has(e.id));
  const keeping = picked.some((e) => !kept.has(e.id));
  return { targets: picked.filter((e) => kept.has(e.id) !== keeping), keeping };
}
