import { Blob as NodeBlob } from 'node:buffer';
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '@/types/api';

const setBookmark = vi.fn().mockResolvedValue(undefined);
const getEntries = vi.fn();
vi.mock('@/api/client', () => ({
  api: { setBookmark: (...a: unknown[]) => setBookmark(...a), getEntries: (...a: unknown[]) => getEntries(...a) },
}));

import { hasCopy, listCopies } from '@/lib/offline/read-later-copies';
import { enqueue, getQueuedStarred } from '@/lib/offline/sync-queue';
import { saveStoryProgress, markStoryFinished } from '@/lib/story-progress';
import { useOfflineStore } from './offline';
import { useEntriesStore } from './entries';
import { useReadLaterCount, useReadLaterStore } from './readLater';
import { useSettingsStore } from './settings';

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

const entry = (id: string, starred = false): Entry => ({
  id, title: `Story ${id}`, url: `https://example.com/${id}`, content: `<p>${id}</p>`, status: 'unread', starred,
  reading_time: 3, published_at: new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + Number(id) * 1000).toISOString(), feed_id: '1',
  feed: { id: '1', title: 'Gazette' },
} as unknown as Entry);

const state = () => useReadLaterStore.getState();
const online = (on: boolean) => Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });

describe('readLater store', () => {
  beforeEach(() => {
    localStorage.clear();
    setBookmark.mockReset().mockResolvedValue(undefined);
    getEntries.mockReset();
    online(true);
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('caches', fakeCaches());
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    useOfflineStore.getState().refresh();
    useReadLaterStore.setState({ kept: new Set(), total: null, pending: new Set() });
    useEntriesStore.setState({ entries: [entry('1'), entry('2'), entry('3')], selectedEntry: entry('1'), entriesCache: {} });
  });

  it('toggle sets the flag, patches the entries at once and saves a copy', async () => {
    const promise = state().toggle(useEntriesStore.getState().entries[0]);
    // Optimistic: flipped before the server answered.
    expect(useEntriesStore.getState().entries[0].starred).toBe(true);
    expect(useEntriesStore.getState().selectedEntry?.starred).toBe(true);
    expect(state().kept.has('1')).toBe(true);
    expect(await promise).toBe(true);
    expect(setBookmark).toHaveBeenCalledWith('1', true);
    expect(hasCopy('1')).toBe(true);
    expect(state().pending.size).toBe(0);

    expect(await state().toggle(entry('1', true))).toBe(false);
    expect(setBookmark).toHaveBeenLastCalledWith('1', false);
    expect(hasCopy('1')).toBe(false);
    expect(useEntriesStore.getState().entries[0].starred).toBe(false);
  });

  it('queues set-bookmark offline and still keeps the copy', async () => {
    online(false);
    await state().toggle(entry('2'));
    expect(setBookmark).not.toHaveBeenCalled();
    expect(getQueuedStarred('2')).toBe(true);
    expect(hasCopy('2')).toBe(true);
    await state().toggle(entry('2', true));
    expect(getQueuedStarred('2')).toBe(false); // last write wins
    expect(hasCopy('2')).toBe(false);
  });

  it('queues when the request fails', async () => {
    setBookmark.mockRejectedValueOnce(new Error('503'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await state().toggle(entry('3'));
    expect(getQueuedStarred('3')).toBe(true);
    expect(state().kept.has('3')).toBe(true);
  });

  it('skips the copy silently when the Cache API is missing, but still sets the flag', async () => {
    Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });
    await expect(state().toggle(entry('1'))).resolves.toBe(true);
    expect(setBookmark).toHaveBeenCalledWith('1', true);
    expect(hasCopy('1')).toBe(false);
    expect(state().kept.has('1')).toBe(true);
  });

  it('setMany keeps and drops several stories with one flag call each', async () => {
    await state().setMany([entry('1'), entry('2')], true);
    expect(setBookmark).toHaveBeenCalledTimes(2);
    expect([...state().kept].sort()).toEqual(['1', '2']);
    expect(listCopies().map((c) => c.id).sort()).toEqual(['1', '2']);
    await state().setMany([entry('1'), entry('2')], false);
    expect(state().kept.size).toBe(0);
    expect(listCopies()).toHaveLength(0);
  });

  it('noteEntries takes the server flag, except for ids with a change in flight or queued', () => {
    useReadLaterStore.setState({ kept: new Set(['5']), pending: new Set(['6']) });
    enqueue({ id: 'bookmark-7', type: 'set-bookmark', payload: { entryId: '7', starred: false } });
    state().noteEntries([
      { id: '4', starred: true },
      { id: '5', starred: false },
      { id: '6', starred: true },
      { id: '7', starred: true },
    ]);
    expect([...state().kept].sort()).toEqual(['4']);
  });

  describe('sync', () => {
    const response = (ids: string[], total = ids.length) => ({ total, entries: ids.map((id) => entry(id, true)) });

    it('copies the newest starred stories up to the cap and counts the server total', async () => {
      getEntries.mockResolvedValue(response(['5', '4', '3', '2', '1']));
      const result = await state().sync({ copyCap: 3 });
      expect(getEntries).toHaveBeenCalledWith(expect.objectContaining({ starred: true, limit: 500 }));
      expect(result).toMatchObject({ total: 5, complete: true, copied: 3 });
      expect(listCopies().map((c) => c.id).sort()).toEqual(['3', '4', '5']);
      expect(state().total).toBe(5);
      expect([...state().kept].sort()).toEqual(['1', '2', '3', '4', '5']);
    });

    it('removes copies of stories that are no longer starred, unless a keep is queued', async () => {
      await state().setMany([entry('8'), entry('9')], true);
      setBookmark.mockClear();
      enqueue({ id: 'bookmark-9', type: 'set-bookmark', payload: { entryId: '9', starred: true } });
      getEntries.mockResolvedValue(response(['1']));
      const result = await state().sync();
      expect(result?.removed).toBe(1);
      expect(hasCopy('8')).toBe(false);
      expect(hasCopy('9')).toBe(true);
      expect(state().kept.has('9')).toBe(true);
      expect(state().kept.has('8')).toBe(false);
    });

    it('does nothing offline or when the request fails', async () => {
      online(false);
      expect(await state().sync()).toBeNull();
      online(true);
      getEntries.mockRejectedValue(new Error('down'));
      expect(await state().sync()).toBeNull();
    });
  });

  it('counts the server total, else the copies', async () => {
    const { result } = renderHook(() => useReadLaterCount());
    expect(result.current).toBe(0);
    await state().setMany([entry('1'), entry('2')], true);
    await vi.waitFor(() => expect(result.current).toBe(2));
    useReadLaterStore.setState({ total: 40 });
    await vi.waitFor(() => expect(result.current).toBe(40));
  });

  describe('Remove once read', () => {
    let stop: () => void;
    beforeEach(async () => {
      useSettingsStore.setState({ readLaterRemoveOnRead: true });
      await state().setMany([entry('1'), entry('2')], true);
      setBookmark.mockClear();
      stop = state().initRemoveOnRead();
    });

    it('drops a kept story when it is finished, not when it is opened', async () => {
      saveStoryProgress(entry('1'), 0.3);
      await Promise.resolve();
      expect(state().kept.has('1')).toBe(true);
      saveStoryProgress(entry('1'), 0.97);
      await vi.waitFor(() => expect(state().kept.has('1')).toBe(false));
      await vi.waitFor(() => expect(hasCopy('1')).toBe(false));
      expect(setBookmark).toHaveBeenCalledWith('1', false);
      expect(state().kept.has('2')).toBe(true);
      stop();
    });

    it('also reacts to markStoryFinished', async () => {
      saveStoryProgress(entry('2'), 0.5);
      markStoryFinished('2');
      await vi.waitFor(() => expect(state().kept.has('2')).toBe(false));
      stop();
    });

    it('does nothing while the setting is off', async () => {
      useSettingsStore.setState({ readLaterRemoveOnRead: false });
      saveStoryProgress(entry('1'), 1);
      await Promise.resolve();
      expect(state().kept.has('1')).toBe(true);
      stop();
    });
  });
});
