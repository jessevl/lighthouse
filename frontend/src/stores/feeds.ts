/**
 * Feeds Store
 * Manages feeds and categories state
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from '@/api/client';
import type { Feed, Category, FeedCounters, CreateFeedRequest, CreateFeedResponse } from '@/types/api';
import { useEntriesStore } from './entries';
import { markApiSuccess } from './connectivity';
import { markRefreshed } from '@/lib/focus-refresh';
import { KEYS } from '@/lib/storage-keys';
import { addReadToday } from '@/lib/read-today';
import { toastUndo } from './toasts';
import type { Entry } from '@/types/api';
import { useMemo } from 'react';
import { articleFeedsOf, mediaFeedsOf } from '@/lib/feed-kind';
import { useMediaStore } from './media';

interface FeedsState {
  // State
  feeds: Feed[];
  categories: Category[];
  counters: FeedCounters | null;
  isLoading: boolean;
  error: string | null;
  /** True while `refresh()` re-fetches entries, counters and feeds. Not persisted. Read by the rail mark, the sync pill and pull-to-refresh. */
  refreshing: boolean;
  /** When the last `refresh()` finished (ms since epoch); null until the first one. Not persisted. */
  lastRefreshedAt: number | null;

  // Actions
  refresh: () => Promise<void>;
  fetchFeeds: () => Promise<void>;
  fetchCategories: () => Promise<void>;
  fetchCounters: () => Promise<void>;
  createFeed: (data: CreateFeedRequest) => Promise<CreateFeedResponse>;
  updateFeed: (id: string, data: Partial<Feed> & { category_id?: string }) => Promise<void>;
  deleteFeed: (id: string) => Promise<void>;
  refreshFeed: (feedId: string) => Promise<void>;
  refreshAllFeeds: () => Promise<void>;
  markFeedAsRead: (feedId: string) => Promise<void>;
  markCategoryAsRead: (categoryId: string) => Promise<void>;
  createCategory: (title: string) => Promise<Category>;
  updateCategory: (id: string, data: { title?: string; hide_globally?: boolean }) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  /** Optimistic: shows the new order at once and reverts on error. With `toast`, offers an Undo that puts the old order back. */
  reorderCategories: (ids: string[], options?: { toast?: string }) => Promise<void>;
  moveCategory: (id: string, delta: -1 | 1) => Promise<void>;
  setCategoryShownInToday: (id: string, shown: boolean) => Promise<void>;
  deleteFolder: (id: string, how: DeleteFolderChoice) => Promise<void>;
  moveFeeds: (feedIds: string[], categoryId: string) => Promise<void>;
}

export type DeleteFolderChoice = { feeds: 'move'; to: string } | { feeds: 'unfollow' };

/** Folder ids in server order. A folder with no position sorts last, then by title. */
export function orderedFolderIds(categories: Category[]): string[] {
  return [...categories]
    .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }))
    .map((c) => c.id);
}

/** Story feeds, memoised for components. */
export function useArticleFeeds(): Feed[] {
  const feeds = useFeedsStore((s) => s.feeds);
  return useMemo(() => articleFeedsOf(feeds), [feeds]);
}

/** Podcast shows in pane order (feed_media.position once known, otherwise by title). */
export function useShows(): Feed[] {
  const feeds = useFeedsStore((s) => s.feeds);
  const positions = useMediaStore((s) => s.positions);
  return useMemo(() => mediaFeedsOf(feeds, 'show', positions), [feeds, positions]);
}

/** YouTube channels in pane order. */
export function useChannels(): Feed[] {
  const feeds = useFeedsStore((s) => s.feeds);
  const positions = useMediaStore((s) => s.positions);
  return useMemo(() => mediaFeedsOf(feeds, 'channel', positions), [feeds, positions]);
}

/** The order after moving `id` one step. Ids in `skip` (folders the panes hide) are stepped over. Null when it cannot move. */
export function movedOrder(ids: string[], id: string, delta: -1 | 1, skip: ReadonlySet<string> = new Set()): string[] | null {
  const from = ids.indexOf(id);
  if (from < 0) return null;
  let to = from + delta;
  while (to >= 0 && to < ids.length && skip.has(ids[to])) to += delta;
  if (to < 0 || to >= ids.length) return null;
  const next = ids.filter((x) => x !== id);
  next.splice(to, 0, id);
  return next;
}

/** "A", "A and B", or "3 feeds". */
function feedNames(feeds: Feed[]): string {
  if (feeds.length === 1) return feeds[0].title;
  if (feeds.length === 2) return `${feeds[0].title} and ${feeds[1].title}`;
  return `${feeds.length} feeds`;
}

/**
 * The ids of the unread stories of a feed or folder, so an Undo can put back exactly those. The loaded list is used first; if the counters say there are more unread than are loaded, the rest is asked of the server (up to 2000). If that fails the loaded ones are all Undo can restore (the server has no "mark these unread by feed" call).
 */
async function collectUnreadIds(scope: { feedId?: string; categoryId?: string }, expected: number): Promise<string[]> {
  const inScope = (e: Entry) => (scope.feedId != null ? e.feed_id === scope.feedId : e.feed?.category?.id === scope.categoryId);
  const loaded = useEntriesStore.getState().entries.filter((e) => e.status === 'unread' && inScope(e)).map((e) => e.id);
  if (expected <= loaded.length || !navigator.onLine) return loaded;
  try {
    const params = { status: 'unread' as const, limit: Math.min(expected, 2000), kind: 'articles' as const };
    const response = scope.feedId != null ? await api.getFeedEntries(scope.feedId, params) : await api.getCategoryEntries(scope.categoryId as string, params);
    return [...new Set([...loaded, ...response.entries.map((e) => e.id)])];
  } catch {
    return loaded;
  }
}

/** Show the stories that are loaded as read, and count them for today. */
function markLoadedRead(ids: string[]) {
  if (ids.length === 0) return;
  const marked = new Set(ids);
  addReadToday(ids.length);
  useEntriesStore.setState((s) => ({
    entries: s.entries.map((e) => (marked.has(e.id) ? { ...e, status: 'read' } : e)),
    selectedEntry: s.selectedEntry && marked.has(s.selectedEntry.id) ? { ...s.selectedEntry, status: 'read' } : s.selectedEntry,
  }));
}

function offerUndo(ids: string[], message: string | undefined, refreshCounters: () => Promise<void>) {
  if (ids.length === 0) return;
  toastUndo(message ?? `Marked ${ids.length} stories read`, () => {
    void useEntriesStore.getState().markEntriesUnread(ids).then(refreshCounters);
  });
}

export const useFeedsStore = create<FeedsState>()(
  persist((set, get) => ({
  // Initial state
  feeds: [],
  categories: [],
  counters: null,
  isLoading: false,
  error: null,
  refreshing: false,
  lastRefreshedAt: null,

  // Re-fetch entries, counters and feeds. The backend scheduler already polls feeds
  // on its own interval, so this does not trigger a server-side refresh.
  refresh: async () => {
    if (get().refreshing) return;
    set({ refreshing: true });
    try {
      await Promise.all([useEntriesStore.getState().fetchEntries(), get().fetchCounters(), get().fetchFeeds()]);
      set({ lastRefreshedAt: Date.now() });
    } finally {
      set({ refreshing: false });
    }
  },

  // Fetch all feeds
  fetchFeeds: async () => {
    // Offline: keep whatever feeds we have, don't set error
    if (!navigator.onLine) return;

    // Only show spinner if we have no data yet
    if (get().feeds.length === 0) {
      set({ isLoading: true, error: null });
    }

    try {
      const feeds = await api.getFeeds();
      set({ feeds, isLoading: false });
      markRefreshed('feeds');
      markApiSuccess();
    } catch (error) {
      // If feeds already populated, keep them silently
      if (get().feeds.length > 0) {
        set({ isLoading: false });
        return;
      }
      set({
        isLoading: false,
        error: error instanceof Error ? error.message : 'Unable to load feeds. Check your connection.',
      });
    }
  },

  // Fetch all categories
  fetchCategories: async () => {
    if (!navigator.onLine && get().categories.length > 0) return;

    try {
      const categories = await api.getCategories();
      set({ categories });
      markApiSuccess();
    } catch (error) {
      // If categories already populated, keep them silently
      if (get().categories.length > 0) return;
      set({
        error: error instanceof Error ? error.message : 'Failed to fetch categories',
      });
    }
  },

  // Fetch feed counters (unread counts)
  fetchCounters: async () => {
    if (!navigator.onLine) return;

    try {
      const counters = await api.getFeedCounters();
      set({ counters });
      markRefreshed('counters');
      markApiSuccess();
    } catch (error) {
      console.error('Failed to fetch counters:', error);
    }
  },

  // Refresh a single feed
  refreshFeed: async (feedId: string) => {
    try {
      await api.refreshFeed(feedId);
      // Re-fetch counters after refresh
      await get().fetchCounters();
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to refresh feed',
      });
    }
  },

  // Refresh all feeds
  refreshAllFeeds: async () => {
    set({ isLoading: true });
    try {
      await api.refreshAllFeeds();
      // Re-fetch counters after refresh
      await get().fetchCounters();
      set({ isLoading: false });
    } catch (error) {
      set({
        isLoading: false,
        error: error instanceof Error ? error.message : 'Failed to refresh feeds',
      });
    }
  },

  // Mark all entries in a feed as read, with Undo for 8 seconds
  markFeedAsRead: async (feedId: string) => {
    try {
      const feed = get().feeds.find((f) => f.id === feedId);
      const unreadIds = await collectUnreadIds({ feedId }, get().counters?.unreads[feedId] ?? 0);
      await api.markFeedAsRead(feedId);
      markLoadedRead(unreadIds);
      // Update counters
      const { counters } = get();
      if (counters) {
        const newCounters = { ...counters, unreads: { ...counters.unreads }, reads: { ...counters.reads } };
        if (newCounters.unreads[feedId]) {
          newCounters.reads[feedId] = (newCounters.reads[feedId] || 0) + newCounters.unreads[feedId];
          newCounters.unreads[feedId] = 0;
        }
        set({ counters: newCounters });
      }
      offerUndo(unreadIds, feed ? `${unreadIds.length} in ${feed.title} marked read` : undefined, () => get().fetchCounters());
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to mark feed as read',
      });
    }
  },

  // Mark all entries in a category as read, with Undo for 8 seconds
  markCategoryAsRead: async (categoryId: string) => {
    try {
      const category = get().categories.find((c) => c.id === categoryId);
      const feedIds = get().feeds.filter((f) => f.category?.id === categoryId).map((f) => f.id);
      const expected = feedIds.reduce((sum, id) => sum + (get().counters?.unreads[id] ?? 0), 0);
      const unreadIds = await collectUnreadIds({ categoryId }, expected);
      await api.markCategoryAsRead(categoryId);
      markLoadedRead(unreadIds);
      // Re-fetch counters to get updated state
      await get().fetchCounters();
      offerUndo(unreadIds, category ? `${unreadIds.length} in ${category.title} marked read` : undefined, () => get().fetchCounters());
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to mark category as read',
      });
    }
  },

  // Create a new feed
  createFeed: async (data: CreateFeedRequest) => {
    const feed = await api.createFeed(data);
    // Refresh feeds list
    await get().fetchFeeds();
    await get().fetchCounters();
    return feed;
  },

  // Update an existing feed
  updateFeed: async (id: string, data: Partial<Feed> & { category_id?: string }) => {
    try {
      await api.updateFeed(id, data);
      // Refresh feeds list
      await get().fetchFeeds();
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to update feed',
      });
      throw error;
    }
  },

  // Delete a feed
  deleteFeed: async (id: string) => {
    try {
      await api.deleteFeed(id);
      // Remove from local state
      set({ feeds: get().feeds.filter(f => f.id !== id) });
      await get().fetchCounters();
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to delete feed',
      });
      throw error;
    }
  },

  // Create a new category
  createCategory: async (title: string) => {
    const category = await api.createCategory(title);
    // Refresh categories list
    await get().fetchCategories();
    return category;
  },

  // Update an existing category
  updateCategory: async (id: string, data: { title?: string; hide_globally?: boolean }) => {
    try {
      await api.updateCategory(id, data);
      // Refresh categories and feeds list (feeds have category embedded)
      await Promise.all([get().fetchCategories(), get().fetchFeeds()]);
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to update category',
      });
      throw error;
    }
  },

  // Delete a category
  deleteCategory: async (id: string) => {
    try {
      await api.deleteCategory(id);
      // Refresh categories list
      await get().fetchCategories();
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to delete category',
      });
      throw error;
    }
  },

  reorderCategories: async (ids, options) => {
    const before = get().categories;
    const previousIds = orderedFolderIds(before);
    const byId = new Map(before.map((c) => [c.id, c]));
    set({ categories: ids.flatMap((id, position) => { const c = byId.get(id); return c ? [{ ...c, position }] : []; }) });
    try {
      set({ categories: await api.reorderCategories(ids) });
    } catch (error) {
      set({ categories: before, error: error instanceof Error ? error.message : 'Failed to reorder folders' });
      throw error;
    }
    if (options?.toast) {
      toastUndo(options.toast, () => {
        void get().reorderCategories(previousIds).catch(() => {});
      });
    }
  },

  moveCategory: async (id, delta) => {
    const { categories } = get();
    const next = movedOrder(orderedFolderIds(categories), id, delta);
    if (!next) return;
    const title = categories.find((c) => c.id === id)?.title ?? 'folder';
    await get().reorderCategories(next, { toast: `Moved ${title}` });
  },

  setCategoryShownInToday: (id, shown) => get().updateCategory(id, { hide_globally: !shown }),

  // Sequential on purpose: the server refuses to delete a folder that still has feeds.
  deleteFolder: async (id, how) => {
    const inFolder = get().feeds.filter((f) => f.category?.id === id);
    for (const feed of inFolder) {
      if (how.feeds === 'move') await get().updateFeed(feed.id, { category_id: how.to });
      else await get().deleteFeed(feed.id);
    }
    await get().deleteCategory(id);
  },

  moveFeeds: async (feedIds, categoryId) => {
    const moving = get().feeds.filter((f) => feedIds.includes(f.id) && f.category?.id !== categoryId);
    if (moving.length === 0) return;
    const before = moving.map((f) => ({ id: f.id, category_id: f.category?.id }));
    for (const feed of moving) await get().updateFeed(feed.id, { category_id: categoryId });
    const target = get().categories.find((c) => c.id === categoryId)?.title ?? 'folder';
    toastUndo(`Moved ${feedNames(moving)} to ${target}`, () => {
      void (async () => {
        for (const b of before) if (b.category_id != null) await get().updateFeed(b.id, { category_id: b.category_id });
      })();
    });
  },
  }), {
    name: KEYS.feeds,
    // Version 2: ids are PocketBase strings. A cache with numeric ids is dropped, and the lists load again.
    version: 2,
    migrate: () => ({ feeds: [], categories: [], counters: null }),
    partialize: (state) => ({
      feeds: state.feeds,
      categories: state.categories,
      counters: state.counters,
    }),
  })
);
