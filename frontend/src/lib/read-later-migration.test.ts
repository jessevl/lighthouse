import { Blob as NodeBlob } from 'node:buffer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '@/types/api';

const setBookmark = vi.fn().mockResolvedValue(undefined);
const getEntries = vi.fn();
vi.mock('@/api/client', () => ({
  api: { setBookmark: (...a: unknown[]) => setBookmark(...a), getEntries: (...a: unknown[]) => getEntries(...a) },
}));

import { hasCopy, saveCopy } from '@/lib/offline/read-later-copies';
import { getQueuedStarred } from '@/lib/offline/sync-queue';
import { KEYS } from '@/lib/storage-keys';
import { useOfflineStore } from '@/stores/offline';
import { useReadLaterStore } from '@/stores/readLater';
import { useToastsStore } from '@/stores/toasts';
import { runReadLaterMigration } from './read-later-migration';

function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  return {
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return {
        put: async (key: string, response: Response) => { store.set(key, response); },
        match: async (key: string) => store.get(key)?.clone(),
        delete: async (key: string) => store.delete(key),
      };
    },
    delete: async (name: string) => stores.delete(name),
  };
}

const entry = (id: string, starred = true): Entry => ({
  id, title: `Story ${id}`, url: `https://example.com/${id}`, content: '<p>x</p>', status: 'unread', starred,
  reading_time: 3, published_at: new Date(Date.UTC(2026, 0, 1) + Number(id) * 1000).toISOString(), feed_id: '1',
  feed: { id: '1', title: 'Gazette' },
} as unknown as Entry);

const online = (on: boolean) => Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });
const merged = () => localStorage.getItem(KEYS.readLaterMerged);
const toasts = () => useToastsStore.getState().toasts;

describe('Read later migration', () => {
  beforeEach(async () => {
    localStorage.clear();
    setBookmark.mockReset().mockResolvedValue(undefined);
    getEntries.mockReset();
    online(true);
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('caches', fakeCaches());
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    useOfflineStore.getState().refresh();
    useReadLaterStore.setState({ kept: new Set(), total: null, pending: new Set() });
    useToastsStore.setState({ toasts: [] });
    // Two stories kept only on this device.
    await saveCopy(entry('1'));
    await saveCopy(entry('2'));
  });

  it('flags the local copies, syncs, finishes as done and toasts once', async () => {
    // The server lists 1 and 2 (just flagged) and 3 (starred elsewhere).
    getEntries.mockResolvedValue({ total: 3, entries: [entry('3'), entry('2'), entry('1')] });
    expect(await runReadLaterMigration()).toBe('done');
    expect(setBookmark).toHaveBeenCalledWith('1', true);
    expect(setBookmark).toHaveBeenCalledWith('2', true);
    expect(merged()).toBe('done');
    expect(hasCopy('3')).toBe(true);
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0].message).toBe('Starred and Read later are one list now: 3 stories in Read later.');

    // After a reload: nothing happens, no toast.
    useToastsStore.setState({ toasts: [] });
    setBookmark.mockClear();
    expect(await runReadLaterMigration()).toBe('done');
    expect(setBookmark).not.toHaveBeenCalled();
    expect(toasts()).toHaveLength(0);
  });

  it('counts local-only items the server does not list yet', async () => {
    setBookmark.mockRejectedValue(new Error('down'));
    getEntries.mockResolvedValue({ total: 1, entries: [entry('9')] });
    await runReadLaterMigration();
    expect(getQueuedStarred('1')).toBe(true);
    expect(toasts()[0].message).toContain('3 stories');
  });

  it('copies at most 100 starred stories', async () => {
    const many = Array.from({ length: 130 }, (_, i) => entry(String(100 + i))).reverse();
    getEntries.mockResolvedValue({ total: 130, entries: many });
    await runReadLaterMigration();
    const copies = useOfflineStore.getState().registry.filter((i) => i.type === 'article');
    // The two local copies are removed (not starred on the server list), the 100 newest are added.
    expect(copies.length).toBeLessThanOrEqual(102);
    expect(hasCopy('229')).toBe(true);
    expect(hasCopy('100')).toBe(false);
  });

  it('offline: queues the flags, stops at flagged, shows no toast, and finishes when online', async () => {
    online(false);
    expect(await runReadLaterMigration()).toBe('flagged');
    expect(merged()).toBe('flagged');
    expect(setBookmark).not.toHaveBeenCalled();
    expect(getQueuedStarred('1')).toBe(true);
    expect(getQueuedStarred('2')).toBe(true);
    expect(toasts()).toHaveLength(0);

    online(true);
    getEntries.mockResolvedValue({ total: 2, entries: [entry('2'), entry('1')] });
    expect(await runReadLaterMigration()).toBe('done');
    expect(setBookmark).not.toHaveBeenCalled(); // the queue sends them, not the migration
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0].message).toContain('2 stories');
  });

  it('shows no toast when there is nothing to report', async () => {
    localStorage.clear();
    useOfflineStore.setState({ registry: [] });
    getEntries.mockResolvedValue({ total: 0, entries: [] });
    await runReadLaterMigration();
    expect(merged()).toBe('done');
    expect(toasts()).toHaveLength(0);
  });

  it('shows no toast on a fresh device that had no copies, though the server lists starred stories', async () => {
    localStorage.clear();
    useOfflineStore.setState({ registry: [] });
    getEntries.mockResolvedValue({ total: 2, entries: [entry('2'), entry('1')] });
    await runReadLaterMigration();
    expect(merged()).toBe('done');
    expect(toasts()).toHaveLength(0);
  });
});
