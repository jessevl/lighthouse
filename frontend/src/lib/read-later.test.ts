import { Blob as NodeBlob } from 'node:buffer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '@/types/api';

const setBookmark = vi.fn().mockResolvedValue(undefined);
vi.mock('@/api/client', () => ({ api: { setBookmark: (...a: unknown[]) => setBookmark(...a), getEntries: vi.fn() } }));

import { useOfflineStore } from '@/stores/offline';
import { useReadLaterStore } from '@/stores/readLater';
import {
  isReadLater,
  READ_LATER_CHANGED,
  toggleReadLater,
} from './read-later';
import { loadCopy } from '@/lib/offline/read-later-copies';

/** A Cache API that keeps responses in a map. */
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

const entry = (id: string, title: string): Entry => ({
  id, title, url: `https://example.com/${id}`, content: `<p>${title} body</p>`,
  status: 'unread', starred: false, reading_time: 3, published_at: '2026-01-01T00:00:00Z', feed_id: '1',
  feed: { id: '1', title: 'Harbor Gazette' },
} as unknown as Entry);

describe('read later facade', () => {
  beforeEach(() => {
    localStorage.clear();
    setBookmark.mockClear();
    useOfflineStore.getState().refresh();
    useReadLaterStore.setState({ kept: new Set(), total: null, pending: new Set() });
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('caches', fakeCaches());
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  });

  it('keeps a story and takes it away again, setting the flag each time', async () => {
    expect(isReadLater('7')).toBe(false);
    expect(await toggleReadLater(entry('7', 'Seven'))).toBe(true);
    expect(isReadLater('7')).toBe(true);
    expect(setBookmark).toHaveBeenLastCalledWith('7', true);
    expect(await toggleReadLater(entry('7', 'Seven'))).toBe(false);
    expect(isReadLater('7')).toBe(false);
    expect(setBookmark).toHaveBeenLastCalledWith('7', false);
  });

  it('saves the entry with its content so it reads offline', async () => {
    await toggleReadLater(entry('3', 'Three'));
    const saved = await loadCopy('3');
    expect(saved?.title).toBe('Three');
    expect(saved?.content).toBe('<p>Three body</p>');
    expect(saved?.starred).toBe(true);
    expect(await loadCopy('99')).toBeNull();
  });

  it('announces every change', async () => {
    const heard = vi.fn();
    window.addEventListener(READ_LATER_CHANGED, heard);
    await toggleReadLater(entry('4', 'Four'));
    await toggleReadLater(entry('4', 'Four'));
    window.removeEventListener(READ_LATER_CHANGED, heard);
    expect(heard).toHaveBeenCalledTimes(2);
  });
});
