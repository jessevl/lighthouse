/**
 * @file triage.ts
 * @description The keyboard triage actions on the focused story (the open one): mark everything above or below it read, with the same Undo as every bulk read, and switch the list between every story and unread only. They read the list order the route publishes (stores/listOrder).
 * Used by: routes/_app.tsx (keys), DockedBar (the bar's menu), EntryContextMenu.
 */
import { idsAbove, idsBelow } from '@/lib/entry-actions';
import { useEntriesStore } from '@/stores/entries';
import { useListOrderStore } from '@/stores/listOrder';
import { useSettingsStore } from '@/stores/settings';
import { useToastsStore } from '@/stores/toasts';
import { scopeKeyOf } from '@/lib/view-scope';

/** What "above" or "below" the open story would mark: the ids and how many are unread. */
export function triageTargets(direction: 'above' | 'below'): { ids: string[]; unread: number; anchored: boolean } {
  const { selectedEntry, entries } = useEntriesStore.getState();
  const order = useListOrderStore.getState().ids;
  if (!selectedEntry) return { ids: [], unread: 0, anchored: false };
  const ids = direction === 'above' ? idsAbove(order, selectedEntry.id) : idsBelow(order, selectedEntry.id);
  const wanted = new Set(ids);
  const unread = entries.filter((e) => wanted.has(e.id) && e.status === 'unread').length;
  return { ids, unread, anchored: true };
}

export function markAround(direction: 'above' | 'below'): void {
  const { ids, unread, anchored } = triageTargets(direction);
  if (!anchored) {
    useToastsStore.getState().push({ message: 'Open a story first', durationMs: 3000 });
    return;
  }
  if (unread === 0) {
    useToastsStore.getState().push({ message: `Nothing unread ${direction}`, durationMs: 3000 });
    return;
  }
  void useEntriesStore.getState().markAllAsRead(ids, `Marked ${unread} ${unread === 1 ? 'story' : 'stories'} ${direction} read`);
}

/** Flips the article list between every story and unread only, and remembers the choice for this view, as Layout is. */
export function toggleUnreadOnly(): void {
  const { status, setFilter, feedId, categoryId, starred, mediaType, viewId } = useEntriesStore.getState();
  const unread = status !== 'unread';
  useSettingsStore.getState().setUnreadForScope(scopeKeyOf({ feedId, categoryId, starred, mediaType, viewId }), unread);
  setFilter({ status: unread ? 'unread' : 'all' });
}

/** The status a view opens with: Unread only when it was left that way (a saved view's own status wins). */
export function statusForScope(scope: string, mediaType: string): 'unread' | 'all' {
  return canToggleUnread(mediaType) && useSettingsStore.getState().unreadByScope[scope] ? 'unread' : 'all';
}

/** True for the lists the unread choice applies to: All feeds, a folder, a feed or a saved view (mediaType 'all'); Read later is a list of kept stories. */
export function canToggleUnread(mediaType: string): boolean {
  return mediaType === 'all';
}
