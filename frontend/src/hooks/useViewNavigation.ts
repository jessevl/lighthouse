/**
 * @file useViewNavigation.ts
 * @description Which view is showing and how to move between views: the entries-store filter as a "view" (Today, All feeds, Read later, a feed, a category, Books), the history for Back, the view scope key (lib/view-scope resolves Layout x Open stories from it), and the back-gesture layers for the reader and history.
 * Pulled out of routes/_app.tsx so the shell WPs edit separate files. No behaviour change.
 * Used by: routes/_app.tsx.
 */
import { useCallback, useEffect, useState } from 'react';
import { useEntriesStore } from '@/stores/entries';
import { scopeKeyOf } from '@/lib/view-scope';
import { statusForScope } from '@/lib/triage';
import { useBooksStore } from '@/stores/books';
import { useBackGestureClose, useBackGestureDepth } from '@/hooks/useBackGestureClose';

export type EntryStatus = 'unread' | 'read' | 'all';
export type MediaType = 'all' | 'books' | 'feeds' | 'readlater' | 'today' | 'listen' | 'watch';

export interface ViewSelection {
  feedId?: string | null;
  categoryId?: string | null;
  starred?: boolean;
  status?: EntryStatus;
  mediaType?: MediaType;
  /** A saved view: its id and the query it holds. */
  viewId?: string | null;
  viewQuery?: string;
}

interface HistoryEntry {
  feedId: string | null;
  categoryId: string | null;
  starred: boolean;
  status: EntryStatus;
  mediaType: MediaType;
  viewId: string | null;
  viewQuery: string;
}

export function useViewNavigation() {
  const feedId = useEntriesStore((s) => s.feedId);
  const categoryId = useEntriesStore((s) => s.categoryId);
  const starred = useEntriesStore((s) => s.starred);
  const status = useEntriesStore((s) => s.status);
  const mediaType = useEntriesStore((s) => s.mediaType);
  const viewId = useEntriesStore((s) => s.viewId);
  const viewQuery = useEntriesStore((s) => s.viewQuery);
  const selectedEntry = useEntriesStore((s) => s.selectedEntry);
  const setFilter = useEntriesStore((s) => s.setFilter);
  const selectEntry = useEntriesStore((s) => s.selectEntry);

  // Navigation history for proper back behavior
  const [navigationHistory, setNavigationHistory] = useState<HistoryEntry[]>([]);

  // lib/view-scope resolves Layout x Open stories from this key in render (a selector, not synced state).
  const viewScopeKey = scopeKeyOf({ mediaType, feedId, categoryId, viewId });

  useEffect(() => {
    if (mediaType !== 'books') {
      const { isReaderOpen, closeReader } = useBooksStore.getState();
      if (isReaderOpen) {
        closeReader();
      }
    }
  }, [mediaType]);

  const handleSelectView = useCallback((view: ViewSelection, addToHistory = true) => {
    const nextView = {
      feedId: view.feedId ?? null,
      categoryId: view.categoryId ?? null,
      starred: view.starred ?? false,
      status: view.status ?? 'all' as const,
      mediaType: view.mediaType ?? 'all' as const,
      viewId: view.viewId ?? null,
      viewQuery: view.viewQuery ?? '',
    };

    // Save current view to history before navigating (if not explicitly prevented)
    if (addToHistory) {
      setNavigationHistory(prev => [...prev, {
        feedId: feedId ?? null,
        categoryId: categoryId ?? null,
        starred: starred ?? false,
        status: status ?? 'all',
        mediaType: mediaType ?? 'all',
        viewId,
        viewQuery,
      }]);
    }

    // A view opens as it was left: Unread only is remembered per view like Layout, unless the selection names a status.
    if (!view.status) nextView.status = statusForScope(scopeKeyOf(nextView), nextView.mediaType);
    setFilter(nextView);
  }, [setFilter, feedId, categoryId, starred, status, mediaType, viewId, viewQuery]);

  // Go back to previous view
  const handleGoBack = useCallback(() => {
    if (selectedEntry) {
      selectEntry(null);
    } else if (navigationHistory.length > 0) {
      // Pop the last view from history and navigate to it
      const lastView = navigationHistory[navigationHistory.length - 1];
      setNavigationHistory(prev => prev.slice(0, -1));

      // Navigate without adding to history
      setFilter({
        feedId: lastView.feedId,
        categoryId: lastView.categoryId,
        starred: lastView.starred,
        status: lastView.status,
        mediaType: lastView.mediaType,
        viewId: lastView.viewId,
        viewQuery: lastView.viewQuery,
      });
    }
  }, [selectedEntry, selectEntry, navigationHistory, setFilter]);

  // Let Android/iOS PWA back gestures close the currently open screen
  // (reader or drill-down view) instead of exiting the whole app.
  const isReaderOpen = !!selectedEntry;
  useBackGestureClose(isReaderOpen, handleGoBack);
  useBackGestureDepth(navigationHistory.length, handleGoBack);

  return {
    viewScopeKey,
    handleSelectView,
  };
}
