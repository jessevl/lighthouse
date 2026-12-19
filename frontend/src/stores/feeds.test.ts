import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFeedsStore, movedOrder, orderedFolderIds } from './feeds';
import { useToastsStore } from './toasts';
import { api } from '@/api/client';
import type { Feed } from '@/types/api';
import { useEntriesStore } from './entries';

describe('feeds store refresh', () => {
  beforeEach(() => {
    useFeedsStore.setState({ refreshing: false, lastRefreshedAt: null });
    vi.restoreAllMocks();
  });

  it('flips refreshing on while fetching and off when done, and stamps lastRefreshedAt', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(useEntriesStore.getState(), 'fetchEntries').mockImplementation(() => gate);
    vi.spyOn(useFeedsStore.getState(), 'fetchCounters').mockResolvedValue();
    vi.spyOn(useFeedsStore.getState(), 'fetchFeeds').mockResolvedValue();

    const run = useFeedsStore.getState().refresh();
    expect(useFeedsStore.getState().refreshing).toBe(true);
    release();
    await run;
    expect(useFeedsStore.getState().refreshing).toBe(false);
    expect(useFeedsStore.getState().lastRefreshedAt).not.toBeNull();
  });

  it('turns refreshing off when a fetch rejects, without stamping lastRefreshedAt', async () => {
    vi.spyOn(useEntriesStore.getState(), 'fetchEntries').mockRejectedValue(new Error('boom'));
    vi.spyOn(useFeedsStore.getState(), 'fetchCounters').mockResolvedValue();
    vi.spyOn(useFeedsStore.getState(), 'fetchFeeds').mockResolvedValue();

    await expect(useFeedsStore.getState().refresh()).rejects.toThrow('boom');
    expect(useFeedsStore.getState().refreshing).toBe(false);
    expect(useFeedsStore.getState().lastRefreshedAt).toBeNull();
  });

  it('ignores a second refresh while one is running', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const fetchEntries = vi.spyOn(useEntriesStore.getState(), 'fetchEntries').mockImplementation(() => gate);
    vi.spyOn(useFeedsStore.getState(), 'fetchCounters').mockResolvedValue();
    vi.spyOn(useFeedsStore.getState(), 'fetchFeeds').mockResolvedValue();

    const first = useFeedsStore.getState().refresh();
    await useFeedsStore.getState().refresh();
    expect(fetchEntries).toHaveBeenCalledTimes(1);
    release();
    await first;
  });
});

describe('folder order helpers', () => {
  it('movedOrder moves one step, stops at the ends and steps over skipped ids', () => {
    expect(movedOrder(['1', '2', '3'], '2', -1)).toEqual(['2', '1', '3']);
    expect(movedOrder(['1', '2', '3'], '2', 1)).toEqual(['1', '3', '2']);
    expect(movedOrder(['1', '2', '3'], '1', -1)).toBeNull();
    expect(movedOrder(['1', '2', '3'], '3', 1)).toBeNull();
    expect(movedOrder(['1', '2', '3'], '9', 1)).toBeNull();
    expect(movedOrder(['1', '2', '3'], '1', 1, new Set(['2']))).toEqual(['2', '3', '1']);
    expect(movedOrder(['1', '2'], '1', 1, new Set(['2']))).toBeNull();
  });

  it('orderedFolderIds follows position, then title', () => {
    const c = (id: string, title: string, position?: number) => ({ id, title, user_id: '1', hide_globally: false, position });
    expect(orderedFolderIds([c('1', 'B', 1), c('2', 'A', 0), c('3', 'Z'), c('4', 'C')])).toEqual(['2', '1', '4', '3']);
  });
});

describe('folder actions', () => {
  const cat = (id: string, title: string, position: number) => ({ id, title, user_id: '1', hide_globally: false, position });
  const feed = (id: string, title: string, categoryId: string) => ({ id, title, category: cat(categoryId, 'x', 0) }) as unknown as Feed;
  const toasts = () => useToastsStore.getState().toasts;

  beforeEach(() => {
    vi.restoreAllMocks();
    useToastsStore.setState({ toasts: [] });
    useFeedsStore.setState({ categories: [cat('1', 'A', 0), cat('2', 'B', 1), cat('3', 'C', 2)], feeds: [] });
  });

  it('moveCategory reorders optimistically and the Undo toast restores the old order', async () => {
    const calls: string[][] = [];
    vi.spyOn(api, 'reorderCategories').mockImplementation(async (ids) => {
      calls.push(ids);
      return ids.map((id, i) => cat(id, String.fromCharCode(64 + Number(id)), i));
    });
    await useFeedsStore.getState().moveCategory('2', -1);
    expect(calls).toEqual([['2', '1', '3']]);
    expect(useFeedsStore.getState().categories.map((c) => c.id)).toEqual(['2', '1', '3']);
    expect(toasts()[0].message).toBe('Moved B');
    toasts()[0].onAction?.();
    await vi.waitFor(() => expect(calls).toEqual([['2', '1', '3'], ['1', '2', '3']]));
    await vi.waitFor(() => expect(useFeedsStore.getState().categories.map((c) => c.id)).toEqual(['1', '2', '3']));
  });

  it('reorderCategories reverts when the server refuses', async () => {
    vi.spyOn(api, 'reorderCategories').mockRejectedValue(new Error('no'));
    await expect(useFeedsStore.getState().reorderCategories(['3', '2', '1'])).rejects.toThrow('no');
    expect(useFeedsStore.getState().categories.map((c) => c.id)).toEqual(['1', '2', '3']);
  });

  it('deleteFolder moves each feed, then deletes the folder', async () => {
    const order: string[] = [];
    useFeedsStore.setState({ feeds: [feed('10', 'F1', '1'), feed('11', 'F2', '1'), feed('12', 'Other', '2')] });
    vi.spyOn(api, 'updateFeed').mockImplementation(async (id) => { order.push(`move ${id}`); return {} as Feed; });
    vi.spyOn(api, 'deleteCategory').mockImplementation(async (id) => { order.push(`delete folder ${id}`); });
    vi.spyOn(api, 'getFeeds').mockResolvedValue([]);
    vi.spyOn(api, 'getCategories').mockResolvedValue([]);
    await useFeedsStore.getState().deleteFolder('1', { feeds: 'move', to: '3' });
    expect(order).toEqual(['move 10', 'move 11', 'delete folder 1']);
  });

  it('deleteFolder unfollows each feed, then deletes the folder', async () => {
    const order: string[] = [];
    useFeedsStore.setState({ feeds: [feed('10', 'F1', '1'), feed('12', 'Other', '2')] });
    vi.spyOn(api, 'deleteFeed').mockImplementation(async (id) => { order.push(`unfollow ${id}`); });
    vi.spyOn(api, 'deleteCategory').mockImplementation(async (id) => { order.push(`delete folder ${id}`); });
    vi.spyOn(useFeedsStore.getState(), 'fetchCounters').mockResolvedValue();
    vi.spyOn(api, 'getCategories').mockResolvedValue([]);
    await useFeedsStore.getState().deleteFolder('1', { feeds: 'unfollow' });
    expect(order).toEqual(['unfollow 10', 'delete folder 1']);
  });

  it('setCategoryShownInToday flips hide_globally', async () => {
    const update = vi.spyOn(api, 'updateCategory').mockResolvedValue(cat('1', 'A', 0));
    vi.spyOn(api, 'getCategories').mockResolvedValue([]);
    vi.spyOn(api, 'getFeeds').mockResolvedValue([]);
    await useFeedsStore.getState().setCategoryShownInToday('1', false);
    expect(update).toHaveBeenCalledWith('1', { hide_globally: true });
  });
});
