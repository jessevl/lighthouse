import { beforeEach, describe, expect, it, vi } from 'vitest';

const updateEntries = vi.fn().mockResolvedValue(undefined);
const markFeedAsRead = vi.fn().mockResolvedValue(undefined);
const getFeedEntries = vi.fn();
const getEntries = vi.fn();
const setBookmark = vi.fn().mockResolvedValue(undefined);
vi.mock('@/api/client', () => ({
  api: {
    updateEntries: (...args: unknown[]) => updateEntries(...args),
    markFeedAsRead: (...args: unknown[]) => markFeedAsRead(...args),
    getFeedEntries: (...args: unknown[]) => getFeedEntries(...args),
    getCategoryEntries: vi.fn(),
    getEntries: (...args: unknown[]) => getEntries(...args),
    setBookmark: (...args: unknown[]) => setBookmark(...args),
  },
}));

import { useEntriesStore } from './entries';
import { useFeedsStore } from './feeds';
import { useToastsStore } from './toasts';
import { useReadLaterStore } from './readLater';
import { useOfflineStore } from './offline';
import { saveCopy } from '@/lib/offline/read-later-copies';
import { Blob as NodeBlob } from 'node:buffer';
import type { Entry } from '@/types/api';

const entry = (id: string, status: 'read' | 'unread', feedId = '1') => ({ id, status, feed_id: feedId, title: `Story ${id}`, starred: false }) as Entry;
const statuses = () => Object.fromEntries(useEntriesStore.getState().entries.map((e) => [e.id, e.status]));

describe('Mark all read with Undo', () => {
  beforeEach(() => {
    localStorage.clear();
    updateEntries.mockClear();
    useToastsStore.setState({ toasts: [] });
    useEntriesStore.setState({ entries: [entry('1', 'unread'), entry('2', 'read'), entry('3', 'unread'), entry('4', 'unread')], selectedEntry: null });
  });

  it('marks the unread read in one call, with no confirm, and offers Undo for 8 seconds', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const marked = await useEntriesStore.getState().markAllAsRead();
    expect(marked).toEqual(['1', '3', '4']);
    expect(statuses()).toEqual({ 1: 'read', 2: 'read', 3: 'read', 4: 'read' });
    expect(updateEntries).toHaveBeenCalledTimes(1);
    expect(updateEntries).toHaveBeenCalledWith({ entry_ids: ['1', '3', '4'], status: 'read' });
    expect(confirm).not.toHaveBeenCalled();
    const [toast] = useToastsStore.getState().toasts;
    expect(toast.message).toBe('Marked 3 stories read');
    expect(toast.actionLabel).toBe('Undo');
    expect(toast.durationMs).toBe(8000);
  });

  it('Undo restores exactly the previously unread set, not the story that was already read', async () => {
    await useEntriesStore.getState().markAllAsRead();
    updateEntries.mockClear();
    useToastsStore.getState().toasts[0].onAction?.();
    await vi.waitFor(() => expect(updateEntries).toHaveBeenCalled());
    expect(statuses()).toEqual({ 1: 'unread', 2: 'read', 3: 'unread', 4: 'unread' });
    expect(updateEntries).toHaveBeenCalledWith({ entry_ids: ['1', '3', '4'], status: 'unread' });
  });

  it('only touches the ids it is given (mark everything above)', async () => {
    const marked = await useEntriesStore.getState().markAllAsRead(['1', '2', '3'], 'Marked 2 stories above read');
    expect(marked).toEqual(['1', '3']);
    expect(statuses()[4]).toBe('unread');
  });

  it('queues the change for later when the server call fails', async () => {
    updateEntries.mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await useEntriesStore.getState().markAllAsRead();
    const queue = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.includes('sync')) as string) ?? '[]');
    expect(queue.map((q: { id: string }) => q.id).sort()).toEqual(['read-1', 'read-3', 'read-4']);
  });

  it('shows no toast when nothing was unread', async () => {
    useEntriesStore.setState({ entries: [entry('1', 'read')] });
    expect(await useEntriesStore.getState().markAllAsRead()).toEqual([]);
    expect(useToastsStore.getState().toasts).toEqual([]);
  });
});

describe('Mark a feed read with Undo', () => {
  it('snapshots the feed unread (including ones not loaded) and Undo marks the same ids unread', async () => {
    localStorage.clear();
    updateEntries.mockClear();
    useToastsStore.setState({ toasts: [] });
    useEntriesStore.setState({ entries: [entry('1', 'unread', '7'), entry('2', 'unread', '8')] });
    useFeedsStore.setState({ feeds: [{ id: '7', title: 'Ars' } as never], counters: { unreads: { 7: 3 }, reads: {} } as never });
    vi.spyOn(useFeedsStore.getState(), 'fetchCounters').mockResolvedValue();
    getFeedEntries.mockResolvedValue({ entries: [entry('1', 'unread', '7'), entry('5', 'unread', '7'), entry('6', 'unread', '7')], total: 3 });

    await useFeedsStore.getState().markFeedAsRead('7');
    expect(markFeedAsRead).toHaveBeenCalledWith('7');
    expect(statuses()[1]).toBe('read');
    expect(statuses()[2]).toBe('unread');
    const [toast] = useToastsStore.getState().toasts;
    expect(toast.message).toBe('3 in Ars marked read');

    toast.onAction?.();
    await vi.waitFor(() => expect(updateEntries).toHaveBeenCalledWith({ entry_ids: ['1', '5', '6'], status: 'unread' }));
    expect(statuses()[1]).toBe('unread');
  });
});

describe('Read later in the entries store', () => {
  const online = (on: boolean) => Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });
  const full = (id: string, starred: boolean, day: number): Entry => ({
    id, status: 'unread', feed_id: '1', title: `Story ${id}`, starred, content: '<p>x</p>', published_at: new Date(Date.UTC(2026, 0, day)).toISOString(),
  }) as Entry;

  beforeEach(() => {
    localStorage.clear();
    online(true);
    getEntries.mockReset();
    setBookmark.mockClear();
    useOfflineStore.getState().refresh();
    useReadLaterStore.setState({ kept: new Set(), total: null, pending: new Set() });
    useEntriesStore.setState({ entries: [], selectedEntry: null, entriesCache: {}, mediaType: 'all', feedId: null, categoryId: null });
  });

  it('patchStarred flips every loaded copy at once, with no request', () => {
    useEntriesStore.setState({
      entries: [entry('1', 'unread'), entry('2', 'unread')],
      selectedEntry: entry('1', 'unread'),
      entriesCache: { k: { entries: [entry('1', 'unread')], total: 1, offset: 1, hasMore: false } },
    });
    useEntriesStore.getState().patchStarred(['1'], true);
    const state = useEntriesStore.getState();
    expect(state.entries.map((e) => e.starred)).toEqual([true, false]);
    expect(state.selectedEntry?.starred).toBe(true);
    expect(state.entriesCache.k.entries[0].starred).toBe(true);
    expect(setBookmark).not.toHaveBeenCalled();
  });

  it('fetchEntries takes the server flag for the stories it loads', async () => {
    getEntries.mockResolvedValue({ total: 1, entries: [full('5', true, 3)] });
    await useEntriesStore.getState().fetchEntries();
    expect(useReadLaterStore.getState().kept.has('5')).toBe(true);
  });

  describe('the Read later view', () => {
    beforeEach(() => {
      vi.stubGlobal('Blob', NodeBlob);
      useEntriesStore.setState({ mediaType: 'readlater' });
    });

    it('online: lists the server starred stories and adds a keep that is still queued', async () => {
      vi.stubGlobal('caches', (() => {
        const store = new Map<string, Response>();
        return { open: async () => ({ put: async (k: string, r: Response) => { store.set(k, r); }, match: async (k: string) => store.get(k)?.clone(), delete: async (k: string) => store.delete(k) }) };
      })());
      Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
      await saveCopy(full('9', true, 5)); // kept here, flag not on the server yet
      useReadLaterStore.setState({ pending: new Set(['9']) });
      getEntries.mockResolvedValue({ total: 2, entries: [full('2', true, 2), full('1', true, 1)] });
      await useEntriesStore.getState().fetchEntries();
      expect(getEntries).toHaveBeenCalledWith(expect.objectContaining({ starred: true, limit: 100 }));
      const state = useEntriesStore.getState();
      expect(state.entries.map((e) => e.id)).toEqual(['9', '2', '1']);
      expect(state.entries.every((e) => e.starred)).toBe(true);
      expect(state.total).toBe(3);
    });

    it('offline: lists the copies and never calls the API', async () => {
      vi.stubGlobal('caches', (() => {
        const store = new Map<string, Response>();
        return { open: async () => ({ put: async (k: string, r: Response) => { store.set(k, r); }, match: async (k: string) => store.get(k)?.clone(), delete: async (k: string) => store.delete(k) }) };
      })());
      Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
      await saveCopy(full('4', true, 4));
      online(false);
      await useEntriesStore.getState().fetchEntries();
      expect(getEntries).not.toHaveBeenCalled();
      expect(useEntriesStore.getState().entries.map((e) => e.id)).toEqual(['4']);
    });

    it('falls back to the copies when the server cannot be reached', async () => {
      vi.stubGlobal('caches', (() => {
        const store = new Map<string, Response>();
        return { open: async () => ({ put: async (k: string, r: Response) => { store.set(k, r); }, match: async (k: string) => store.get(k)?.clone(), delete: async (k: string) => store.delete(k) }) };
      })());
      Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
      await saveCopy(full('4', true, 4));
      getEntries.mockRejectedValue(new Error('down'));
      await useEntriesStore.getState().fetchEntries();
      expect(useEntriesStore.getState().entries.map((e) => e.id)).toEqual(['4']);
    });
  });
});

describe('Unread only while the list has more to load', () => {
  beforeEach(() => {
    getEntries.mockReset();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    // All feeds, every story: two of the four loaded are unread, and the server holds more.
    useEntriesStore.setState({
      status: 'all', feedId: null, categoryId: null, starred: false, searchQuery: '', mediaType: 'all', viewId: null, viewQuery: '',
      entries: [entry('1', 'unread'), entry('2', 'read'), entry('3', 'unread'), entry('4', 'read')],
      total: 9, offset: 4, hasMore: true, isLoading: false, isRefetching: false, isLoadingMore: false, entriesCache: {}, selectedEntry: null,
    });
  });

  it('asks for no more while the first unread page is on its way, so that page lands and the list has no duplicates', async () => {
    let answer: (value: { total: number; entries: Entry[] }) => void = () => {};
    getEntries.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    useEntriesStore.getState().setFilter({ status: 'unread' });
    // The loaded unread stories show at once, the server's page is on its way.
    expect(useEntriesStore.getState().entries.map((e) => e.id)).toEqual(['1', '3']);
    expect(useEntriesStore.getState().isRefetching).toBe(true);

    // The list's foot comes into view meanwhile (the list is short now): no second request.
    await useEntriesStore.getState().fetchMoreEntries();
    expect(getEntries).toHaveBeenCalledTimes(1);

    answer({ total: 3, entries: [entry('1', 'unread'), entry('3', 'unread'), entry('5', 'unread')] });
    await vi.waitFor(() => expect(useEntriesStore.getState().isRefetching).toBe(false));
    const state = useEntriesStore.getState();
    expect(state.entries.map((e) => e.id)).toEqual(['1', '3', '5']);
    expect(state.hasMore).toBe(false);
  });
});
