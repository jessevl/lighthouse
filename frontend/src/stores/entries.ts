/**
 * Entries Store
 * Manages entries/articles state and pagination
 */

import { create } from 'zustand';
import { api } from '@/api/client';
import type { Entry, EntryQueryParams } from '@/types/api';
import { useFeedsStore } from './feeds';
import { markApiSuccess } from './connectivity';
import { markRefreshed } from '@/lib/focus-refresh';
import { dequeue, enqueue } from '@/lib/offline/sync-queue';
import { addReadToday, subtractReadToday } from '@/lib/read-today';
import { MARKED_ALL_READ, restoreRows, sweepDuration, sweepRows, sweeps } from '@/lib/marked-sweep';
import { toastUndo } from './toasts';
import { listCopies, loadCopy } from '@/lib/offline/read-later-copies';
import { getQueuedStarred } from '@/lib/offline/sync-queue';
import { useReadLaterStore } from './readLater';
import { filterParams, parseSearch } from '@/lib/search-filters';
import { toFtsQuery } from '@/lib/search-query';

let latestEntriesRequestId = 0;

/** The query parameters of a saved view: its words as a search and its filters; the bar's Unread choice narrows it further. */
function viewParams(query: string, status: 'unread' | 'read' | 'all'): EntryQueryParams {
  const { feeds, categories } = useFeedsStore.getState();
  const parsed = parseSearch(query, feeds, categories);
  const params: EntryQueryParams = { ...filterParams(parsed) };
  const fts = toFtsQuery(parsed.text);
  if (fts) params.search = fts;
  if (status !== 'all') params.status = status;
  return params;
}

function hasOwn<Key extends PropertyKey>(value: object, key: Key): value is Record<Key, unknown> {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function buildFilterKey(filter: Pick<EntriesState, 'status' | 'feedId' | 'categoryId' | 'starred' | 'searchQuery' | 'mediaType'> & { viewId?: string | null; viewQuery?: string }): string {
  return JSON.stringify([
    filter.viewId ?? null,
    filter.viewQuery ?? '',
    filter.status,
    filter.feedId,
    filter.categoryId,
    filter.starred,
    filter.searchQuery,
    filter.mediaType,
  ]);
}

type ClientFilterSnapshot = Pick<EntriesState, 'feedId' | 'categoryId' | 'mediaType'>;

function applyClientSideFilters(entries: Entry[], filter: ClientFilterSnapshot): Entry[] {
  const { feeds, categories } = useFeedsStore.getState();

  const hiddenFeedIds = new Set(feeds.filter((feed) => feed.hide_globally).map((feed) => feed.id));
  const hiddenCategoryIds = new Set(categories.filter((category) => category.hide_globally).map((category) => category.id));

  let filtered = entries;

  if (filter.feedId === null && filter.categoryId === null) {
    filtered = filtered.filter((entry) => {
      if (entry.feed_id && hiddenFeedIds.has(entry.feed_id)) {
        return false;
      }

      if (entry.feed?.category?.id && hiddenCategoryIds.has(entry.feed.category.id)) {
        return false;
      }

      return true;
    });
  }

  return filtered;
}

function usesClientSideFilteredPagination(filter: ClientFilterSnapshot): boolean {
  return filter.feedId === null && filter.categoryId === null;
}

interface EntriesState {
  entriesCache: Record<string, {
    entries: Entry[];
    total: number;
    offset: number;
    hasMore: boolean;
  }>;

  // State
  entries: Entry[];
  selectedEntry: Entry | null;
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  isLoading: boolean;
  isLoadingMore: boolean;
  isRefetching: boolean;
  error: string | null;

  // Filter state
  status: 'unread' | 'read' | 'all';
  feedId: string | null;
  categoryId: string | null;
  starred: boolean;
  searchQuery: string;
  /** A saved view on screen (its id and the query it was saved with); null for every other view. */
  viewId: string | null;
  viewQuery: string;
  mediaType: 'all' | 'books' | 'feeds' | 'readlater' | 'today' | 'listen' | 'watch';

  // Actions
  fetchEntries: (reset?: boolean) => Promise<void>;
  fetchMoreEntries: () => Promise<void>;
  setFilter: (filter: Partial<Pick<EntriesState, 'status' | 'feedId' | 'categoryId' | 'starred' | 'searchQuery' | 'mediaType' | 'viewId' | 'viewQuery'>>) => void;
  selectEntry: (entry: Entry | null) => void;
  markAsRead: (entryId: string) => Promise<void>;
  markAsUnread: (entryId: string) => Promise<void>;
  /** Sets `starred` on every loaded copy of these stories (the list, the open story, the cached lists) at once. No request is made. */
  patchStarred: (ids: string[], on: boolean) => void;
  /**
   * What fetching the article taught the server, on every loaded copy of the story: its picture (the list and cards show
   * it without a reload) and its links (a Hacker News story moved to its article). Empty values are ignored. No request is made.
   */
  patchFetched: (id: string, fields: Partial<Pick<Entry, 'url' | 'comments_url' | 'image_url'>>) => void;
  /** Mark these stories read in one call (optimistic, offline queue kept). Returns the ids that were unread. */
  markEntriesRead: (ids: string[], extra?: Entry[]) => Promise<string[]>;
  /** Mark these stories unread in one call (optimistic, offline queue kept); ids that are not loaded are sent to the server all the same. */
  markEntriesUnread: (ids: string[]) => Promise<void>;
  /** Mark the stories that are unread now (among `ids`, default every loaded story) as read and offer Undo for 8 seconds; no confirm dialog. Returns the ids it marked. `extra` are stories the list does not hold (search results); their status is read from them. */
  markAllAsRead: (ids?: string[], label?: string, extra?: Entry[]) => Promise<string[]>;
  
  // Getters
  getFilteredEntries: () => Entry[];
}

export const useEntriesStore = create<EntriesState>((set, get) => ({
  // Initial state
  entriesCache: {},
  entries: [],
  selectedEntry: null,
  total: 0,
  offset: 0,
  limit: 50,
  hasMore: false,
  isLoading: false,
  isLoadingMore: false,
  isRefetching: false,
  error: null,

  // Filter state: lists show every story; read ones step back (entries.css).
  status: 'all',
  feedId: null,
  categoryId: null,
  starred: false,
  searchQuery: '',
  viewId: null,
  viewQuery: '',
  mediaType: 'today',

  // Get entries filtered by media type and hide_globally (client-side filtering since Lighthouse doesn't support this)
  getFilteredEntries: () => {
    const { entries, mediaType, feedId, categoryId } = get();

    return applyClientSideFilters(entries, { mediaType, feedId, categoryId });
  },

  // Fetch entries with current filters
  fetchEntries: async (reset = true) => {
    const requestId = ++latestEntriesRequestId;
    const { status, feedId, categoryId, starred, searchQuery, limit, mediaType, viewId, viewQuery } = get();
    // Today is the bound edition (stores/edition.ts), not a list this store fetches.
    if (mediaType === 'today' || mediaType === 'listen' || mediaType === 'watch') {
      set({ isLoading: false, isRefetching: false, isLoadingMore: false, hasMore: false });
      return;
    }
    const filterSnapshot: ClientFilterSnapshot = { feedId, categoryId, mediaType };
    const filterKey = buildFilterKey({ status, feedId, categoryId, starred, searchQuery, mediaType, viewId, viewQuery });

    if (reset) {
      if (get().entries.length === 0) {
        set({ isLoading: true, error: null, offset: 0 });
      } else {
        // Already have entries — keep them visible, show subtle refetch indicator
        set({ isRefetching: true, error: null, offset: 0 });
      }
    }

    // Read later is the server's starred stories (the 100 newest) plus changes not sent yet; offline, or when the
    // server cannot be reached, it is the copies on this device.
    if (mediaType === 'readlater') {
      const fromCopies = async (): Promise<Entry[]> =>
        (await Promise.all(listCopies().map((item) => loadCopy(item.id)))).filter((entry): entry is Entry => entry !== null);
      let list: Entry[] | null = null;
      let serverTotal = 0;
      if (navigator.onLine) {
        try {
          const response = await api.getEntries({ starred: true, limit: 100, order: 'published_at', direction: 'desc', kind: 'articles' });
          const shown = new Set(response.entries.map((e) => e.id));
          // Stories kept here whose flag is not on the server yet (queued or in flight), from their copies.
          const readLater = useReadLaterStore.getState();
          const local = (await fromCopies()).filter((e) =>
            !shown.has(e.id) && (readLater.pending.has(e.id) || getQueuedStarred(e.id) === true),
          );
          list = [...response.entries, ...local].sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
          serverTotal = response.total + local.length;
          markApiSuccess();
        } catch {
          list = null;
        }
      }
      if (requestId !== latestEntriesRequestId) return;
      if (list === null) list = await fromCopies();
      if (requestId !== latestEntriesRequestId) return;
      const kept = list.map((e) => (e.starred ? e : { ...e, starred: true }));
      set({ entries: kept, total: serverTotal || kept.length, offset: kept.length, hasMore: false, isLoading: false, isRefetching: false, error: null });
      if (navigator.onLine) void useReadLaterStore.getState().sync();
      return;
    }

    // Offline: keep existing data, don't error
    if (!navigator.onLine) {
      set({ isLoading: false, isRefetching: false });
      return;
    }

    try {
      const baseParams: EntryQueryParams = {
        limit,
        order: 'published_at',
        direction: 'desc',
        // Feeds, folders and Read later are stories only; shows and channels live in Listen and Watch.
        kind: 'articles',
      };

      if (status !== 'all') {
        baseParams.status = status;
      }
      if (starred) {
        baseParams.starred = true;
      }
      if (searchQuery) {
        baseParams.search = searchQuery;
      }
      if (categoryId) {
        baseParams.category_id = categoryId;
      }
      if (viewId) Object.assign(baseParams, viewParams(viewQuery, status));

      const fetchPage = async (pageOffset: number) => {
        const params: EntryQueryParams = { ...baseParams, offset: pageOffset };

        if (feedId) {
          return api.getFeedEntries(feedId, params);
        }
        if (categoryId) {
          return api.getCategoryEntries(categoryId, params);
        }
        return api.getEntries(params);
      };

      let accumulatedEntries: Entry[] = [];
      let total = 0;
      let nextOffset = 0;

      while (true) {
        const response = await fetchPage(nextOffset);

        if (requestId !== latestEntriesRequestId) {
          return;
        }

        accumulatedEntries = [...accumulatedEntries, ...response.entries];
        total = response.total;
        nextOffset += response.entries.length;

        const visibleEntries = applyClientSideFilters(accumulatedEntries, filterSnapshot);
        const shouldContinue = usesClientSideFilteredPagination(filterSnapshot)
          && response.entries.length > 0
          && nextOffset < total
          && visibleEntries.length < limit;

        if (!shouldContinue) {
          break;
        }
      }

      useReadLaterStore.getState().noteEntries(accumulatedEntries);
      set((state) => ({
        entries: accumulatedEntries,
        total,
        offset: nextOffset,
        hasMore: nextOffset < total,
        isLoading: false,
        isRefetching: false,
        entriesCache: {
          ...state.entriesCache,
          [filterKey]: {
            entries: accumulatedEntries,
            total,
            offset: nextOffset,
            hasMore: nextOffset < total,
          },
        },
      }));
      markRefreshed('entries');
      markApiSuccess();
    } catch (error) {
      if (requestId !== latestEntriesRequestId) {
        return;
      }

      // Already have data? Silently keep it.
      if (get().entries.length > 0) {
        set({ isLoading: false, isRefetching: false });
        return;
      }
      set({
        isLoading: false,
        isRefetching: false,
        error: error instanceof Error ? error.message : 'Failed to fetch entries',
      });
    }
  },

  // Fetch more entries (pagination)
  fetchMoreEntries: async () => {
    const { status, feedId, categoryId, starred, searchQuery, limit, offset, hasMore, isLoadingMore, isLoading, isRefetching, mediaType, entries, viewId, viewQuery } = get();
    if (mediaType === 'today' || mediaType === 'listen' || mediaType === 'watch') {
      set({ isLoading: false, isRefetching: false, isLoadingMore: false, hasMore: false });
      return;
    }
    const filterSnapshot: ClientFilterSnapshot = { feedId, categoryId, mediaType };
    const filterKey = buildFilterKey({ status, feedId, categoryId, starred, searchQuery, mediaType, viewId, viewQuery });

    // A first page is on its way (a view change or Unread only): its answer sets the offset and hasMore. Asking for more now would
    // page from the old offset onto the stories shown meanwhile, and supersede that answer, so isRefetching would never clear.
    if (!hasMore || isLoadingMore || isLoading || isRefetching) return;

    const requestId = ++latestEntriesRequestId;

    set({ isLoadingMore: true });

    try {
      const baseParams: EntryQueryParams = {
        limit,
        order: 'published_at',
        direction: 'desc',
        // Feeds, folders and Read later are stories only; shows and channels live in Listen and Watch.
        kind: 'articles',
      };

      if (status !== 'all') {
        baseParams.status = status;
      }
      if (starred) {
        baseParams.starred = true;
      }
      if (searchQuery) {
        baseParams.search = searchQuery;
      }
      if (categoryId) {
        baseParams.category_id = categoryId;
      }
      if (viewId) Object.assign(baseParams, viewParams(viewQuery, status));

      const fetchPage = async (pageOffset: number) => {
        const params: EntryQueryParams = { ...baseParams, offset: pageOffset };

        if (feedId) {
          return api.getFeedEntries(feedId, params);
        }
        if (categoryId) {
          return api.getCategoryEntries(categoryId, params);
        }
        return api.getEntries(params);
      };

      const visibleBeforeCount = applyClientSideFilters(entries, filterSnapshot).length;
      let accumulatedEntries: Entry[] = [];
      let total = offset;
      let nextOffset = offset;

      while (true) {
        const response = await fetchPage(nextOffset);

        if (requestId !== latestEntriesRequestId) {
          return;
        }

        accumulatedEntries = [...accumulatedEntries, ...response.entries];
        total = response.total;
        nextOffset += response.entries.length;

        const visibleAfterCount = applyClientSideFilters([...entries, ...accumulatedEntries], filterSnapshot).length;
        const gainedVisibleEntries = visibleAfterCount > visibleBeforeCount;
        const shouldContinue = usesClientSideFilteredPagination(filterSnapshot)
          && response.entries.length > 0
          && nextOffset < total
          && !gainedVisibleEntries;

        if (!shouldContinue) {
          break;
        }
      }

      useReadLaterStore.getState().noteEntries(accumulatedEntries);
      set((state) => {
        const nextEntries = [...state.entries, ...accumulatedEntries];
        return {
          entries: nextEntries,
          offset: nextOffset,
          hasMore: nextOffset < total,
          isLoadingMore: false,
          entriesCache: {
            ...state.entriesCache,
            [filterKey]: {
              entries: nextEntries,
              total,
              offset: nextOffset,
              hasMore: nextOffset < total,
            },
          },
        };
      });
    } catch (error) {
      if (requestId !== latestEntriesRequestId) {
        return;
      }

      set({
        isLoadingMore: false,
        error: error instanceof Error ? error.message : 'Failed to fetch more entries',
      });
    }
  },

  // Update filters and re-fetch — clear stale entries when the active view scope changes
  setFilter: (filter) => {
    const current = get();
    const movesView = ['feedId', 'categoryId', 'starred', 'mediaType', 'searchQuery'].some((k) => hasOwn(filter, k));
    const nextFilter = {
      status: hasOwn(filter, 'status') ? (filter.status as EntriesState['status']) : current.status,
      feedId: hasOwn(filter, 'feedId') ? (filter.feedId as EntriesState['feedId']) : current.feedId,
      categoryId: hasOwn(filter, 'categoryId') ? (filter.categoryId as EntriesState['categoryId']) : current.categoryId,
      starred: hasOwn(filter, 'starred') ? (filter.starred as EntriesState['starred']) : current.starred,
      searchQuery: hasOwn(filter, 'searchQuery') ? (filter.searchQuery as EntriesState['searchQuery']) : current.searchQuery,
      mediaType: hasOwn(filter, 'mediaType') ? (filter.mediaType as EntriesState['mediaType']) : current.mediaType,
      // A saved view stays through Unread/All changes and is dropped by moving to any other view.
      viewId: hasOwn(filter, 'viewId') ? (filter.viewId as EntriesState['viewId']) : movesView ? null : current.viewId,
      viewQuery: hasOwn(filter, 'viewQuery') ? (filter.viewQuery as string) : movesView ? '' : current.viewQuery,
    };
    const isScopeChange = buildFilterKey(current) !== buildFilterKey(nextFilter);
    const nextFilterKey = buildFilterKey(nextFilter);
    const cachedScope = current.entriesCache[nextFilterKey];

    // Only the Unread choice flips: the stories already loaded answer at once (the unread ones of them), the server then confirms.
    const sameList = current.feedId === nextFilter.feedId && current.categoryId === nextFilter.categoryId && current.starred === nextFilter.starred &&
      current.searchQuery === nextFilter.searchQuery && current.mediaType === nextFilter.mediaType && current.viewId === nextFilter.viewId;
    const narrowing = !cachedScope && sameList && current.status === 'all' && nextFilter.status === 'unread';
    const seeded = narrowing ? current.entries.filter((e) => e.status === 'unread') : null;

    if (isScopeChange) {
      latestEntriesRequestId += 1;
      set({
        ...nextFilter,
        entries: cachedScope?.entries ?? seeded ?? [],
        total: cachedScope?.total ?? (seeded ? seeded.length : 0),
        offset: cachedScope?.offset ?? (seeded ? seeded.length : 0),
        hasMore: cachedScope?.hasMore ?? (seeded ? current.hasMore : false),
        isLoadingMore: false,
        isRefetching: false,
        error: null,
        selectedEntry: null,
      });
    } else {
      set({ ...nextFilter, selectedEntry: null });
    }

    get().fetchEntries(true);
  },

  // Select an entry for reading
  selectEntry: (entry) => {
    set({ selectedEntry: entry });
    // The route marks it read (handleSelectEntry in routes/_app.tsx), because podcasts and videos are read only once
    // they have played.
  },

  // Mark entry as read (optimistic + offline queue)
  markAsRead: async (entryId: string) => {
    // Count only unread -> read transitions for the caught-up tally
    if (get().entries.find((e) => e.id === entryId)?.status === 'unread') addReadToday(1);
    // Optimistic UI update always
    set((state) => ({
      entries: state.entries.map((e) =>
        e.id === entryId ? { ...e, status: 'read' } : e
      ),
      selectedEntry:
        state.selectedEntry?.id === entryId
          ? { ...state.selectedEntry, status: 'read' }
          : state.selectedEntry,
    }));

    if (!navigator.onLine) {
      enqueue({ id: `read-${entryId}`, type: 'mark-read', payload: { entryId } });
      return;
    }

    try {
      await api.updateEntries({
        entry_ids: [entryId],
        status: 'read',
      });
      markApiSuccess();
    } catch (error) {
      enqueue({ id: `read-${entryId}`, type: 'mark-read', payload: { entryId } });
      console.error('Failed to mark as read:', error);
    }
  },

  // Mark entry as unread (optimistic + offline queue)
  markAsUnread: async (entryId: string) => {
    // Optimistic UI update always
    set((state) => ({
      entries: state.entries.map((e) =>
        e.id === entryId ? { ...e, status: 'unread' } : e
      ),
      selectedEntry:
        state.selectedEntry?.id === entryId
          ? { ...state.selectedEntry, status: 'unread' }
          : state.selectedEntry,
    }));

    if (!navigator.onLine) {
      enqueue({ id: `unread-${entryId}`, type: 'mark-unread', payload: { entryId } });
      return;
    }

    try {
      await api.updateEntries({
        entry_ids: [entryId],
        status: 'unread',
      });
      markApiSuccess();
    } catch (error) {
      enqueue({ id: `unread-${entryId}`, type: 'mark-unread', payload: { entryId } });
      console.error('Failed to mark as unread:', error);
    }
  },

  patchStarred: (ids, on) => {
    const wanted = new Set(ids);
    const patch = (e: Entry) => (wanted.has(e.id) && e.starred !== on ? { ...e, starred: on } : e);
    set((state) => ({
      entries: state.entries.map(patch),
      selectedEntry: state.selectedEntry ? patch(state.selectedEntry) : state.selectedEntry,
      entriesCache: Object.fromEntries(
        Object.entries(state.entriesCache).map(([key, scope]) => [key, { ...scope, entries: scope.entries.map(patch) }]),
      ),
    }));
  },

  patchFetched: (id, fields) => {
    const given = Object.fromEntries(Object.entries(fields).filter(([, v]) => typeof v === 'string' && v !== '')) as Partial<Entry>;
    const keys = Object.keys(given) as (keyof Entry)[];
    const patch = (e: Entry) => (e.id === id && keys.some((k) => e[k] !== given[k]) ? { ...e, ...given } : e);
    set((state) => ({
      entries: state.entries.map(patch),
      selectedEntry: state.selectedEntry ? patch(state.selectedEntry) : state.selectedEntry,
      entriesCache: Object.fromEntries(
        Object.entries(state.entriesCache).map(([key, scope]) => [key, { ...scope, entries: scope.entries.map(patch) }]),
      ),
    }));
  },

  markEntriesRead: async (ids, extra) => {
    const wanted = new Set(ids);
    const loaded = get().entries;
    const loadedIds = new Set(loaded.map((e) => e.id));
    const unreadIds = [...loaded, ...(extra ?? []).filter((e) => !loadedIds.has(e.id))]
      .filter((e) => wanted.has(e.id) && e.status === 'unread')
      .map((e) => e.id);
    if (unreadIds.length === 0) return [];
    const marked = new Set(unreadIds);
    addReadToday(unreadIds.length);
    set((state) => ({
      entries: state.entries.map((e) => (marked.has(e.id) ? { ...e, status: 'read' } : e)),
      selectedEntry: state.selectedEntry && marked.has(state.selectedEntry.id) ? { ...state.selectedEntry, status: 'read' } : state.selectedEntry,
    }));
    await sendStatus(unreadIds, 'read');
    return unreadIds;
  },

  markEntriesUnread: async (ids) => {
    if (ids.length === 0) return;
    // Ids that are not loaded (a folder's older stories) go to the server all the same.
    const marked = new Set(ids);
    subtractReadToday(get().entries.filter((e) => marked.has(e.id) && e.status !== 'unread').length);
    set((state) => ({
      entries: state.entries.map((e) => (marked.has(e.id) ? { ...e, status: 'unread' } : e)),
      selectedEntry: state.selectedEntry && marked.has(state.selectedEntry.id) ? { ...state.selectedEntry, status: 'unread' } : state.selectedEntry,
    }));
    await sendStatus(ids, 'unread');
  },

  markAllAsRead: async (ids, label, extra) => {
    const scope = ids ?? get().entries.map((e) => e.id);
    // The snapshot: exactly the stories that are unread right now. Undo puts back these and no others.
    const before = get().entries;
    const marked = await get().markEntriesRead(scope, extra);
    if (marked.length === 0) return [];
    const count = marked.length;

    // The whole Unread view marked read: the rows lose their dots, slide away (StoryList) and stay out of the list until the next fetch or a view change (Delight vignette 2). Marking a pick or a page leaves the rows where they are.
    let sweepTimer: ReturnType<typeof setTimeout> | null = null;
    let swept: Entry[] = [];
    if (!ids && sweeps(get().status) && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(MARKED_ALL_READ, { detail: { ids: marked } }));
      sweepTimer = setTimeout(() => {
        sweepTimer = null;
        if (!sweeps(get().status)) return;
        const split = sweepRows(get().entries, marked);
        swept = split.swept;
        set({ entries: split.kept });
        // The server holds more unread stories than were loaded: the empty list is not the truth yet.
        if (get().hasMore) void get().fetchEntries(true);
      }, sweepDuration(marked.length));
    }

    toastUndo(label ?? `Marked ${count} ${count === 1 ? 'story' : 'stories'} read`, () => {
      if (sweepTimer) clearTimeout(sweepTimer);
      if (swept.length > 0) {
        const restored = restoreRows(get().entries, swept, before);
        if (restored) set({ entries: restored });
      }
      void get().markEntriesUnread(marked);
    });
    return marked;
  },
}));

/** Send a status change for several stories; what the server does not take now waits in the offline queue. */
async function sendStatus(ids: string[], status: 'read' | 'unread'): Promise<void> {
  const type = status === 'read' ? 'mark-read' : 'mark-unread';
  const queueAll = () => {
    for (const entryId of ids) enqueue({ id: `${status}-${entryId}`, type, payload: { entryId } });
  };
  // A change still waiting in the queue is superseded by this one.
  const opposite = status === 'read' ? 'unread' : 'read';
  for (const entryId of ids) dequeue(`${opposite}-${entryId}`);
  if (!navigator.onLine) {
    queueAll();
    return;
  }
  try {
    await api.updateEntries({ entry_ids: ids, status });
    markApiSuccess();
  } catch (error) {
    queueAll();
    console.error(`Failed to mark ${ids.length} stories ${status}:`, error);
  }
}
