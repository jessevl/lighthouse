/**
 * @file usePendingKeep.ts
 * @description The ids of highlights and bookmarks that wait in the offline queue ("Waiting to sync"). Follows the queue, so the mark goes away when the items are sent.
 * Used by: the story highlight menu, the Commonplace, the book highlight cards.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { pendingKeepIds } from '@/lib/offline/keep-queue';
import { subscribeSyncQueue } from '@/lib/offline/sync-queue';

const snapshot = () => pendingKeepIds().sort().join(',');

export function usePendingKeep(): ReadonlySet<string> {
  const key = useSyncExternalStore(subscribeSyncQueue, snapshot, () => '');
  return useMemo(() => new Set(key ? key.split(',') : []), [key]);
}
