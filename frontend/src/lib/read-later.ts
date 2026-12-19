/**
 * @file read-later.ts
 * @description The facade over Read later: a story is kept when its server `starred` flag is set, and each device holds a copy so it reads offline. The model lives in `stores/readLater.ts` (flag, sync, Remove once read) and `lib/offline/read-later-copies.ts` (copies); this file is the one import for components.
 * Public API: `toggleReadLater(entry)`, `isReadLater(id)`, `useIsReadLater(id)`, `useReadLaterCount()`, `READ_LATER_CHANGED` (a `window` event after any change). For many stories at once use `useReadLaterStore.getState().setMany(entries, on)`.
 * Used by: the docked bar, the Reading pane, the context menu, the selection pill, swipe rows, search.
 */
import { READ_LATER_CHANGED } from '@/lib/offline/read-later-copies';
import { useIsReadLater, useReadLaterCount, useReadLaterStore, type ReadLaterTarget } from '@/stores/readLater';

export { READ_LATER_CHANGED, useIsReadLater, useReadLaterCount };

/** Keeps the story when it is not kept, drops it when it is. Sets the server flag (queued offline) and saves or removes the copy. Resolves to whether it is kept now. */
export function toggleReadLater(entry: ReadLaterTarget): Promise<boolean> {
  return useReadLaterStore.getState().toggle(entry);
}

/** Whether the story is kept (not reactive: use `useIsReadLater` in components). */
export function isReadLater(entryId: string): boolean {
  return useReadLaterStore.getState().kept.has(entryId);
}
