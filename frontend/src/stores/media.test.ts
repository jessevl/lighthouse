import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry, QueueItem } from '@/types/api';

vi.mock('@/api/client', () => ({
  api: {
    getQueue: vi.fn(),
    addToQueue: vi.fn(),
    reorderQueue: vi.fn(),
    removeFromQueue: vi.fn(),
    clearQueue: vi.fn(),
    setMediaState: vi.fn(),
    getMediaSummary: vi.fn(async () => ({ listen: { new: 0, up_next: 0 }, watch: { new: 0, watch_later: 0, left_out: { shorts: 0, live: 0 } }, last_sweep: null })),
  },
}));

import { api } from '@/api/client';
import { useToastsStore } from './toasts';
import { dropFromQueues, insertItem, knownItems, removeItem, reorderItems, useMediaStore } from './media';

const item = (id: string, entryId: string | null, kind: QueueItem['kind'] = 'episode'): QueueItem => ({
  id,
  queue: 'up_next',
  kind,
  entry_id: entryId,
  ref: '',
  title: `item ${id}`,
  position: Number(id),
  added_at: 0,
  entry: null,
});
const entry = (id: string): Entry => ({ id, title: `Episode ${id}` }) as Entry;
const ids = (items: QueueItem[]) => items.map((i) => i.id);

describe('queue reducers', () => {
  const list = [item('1', '11'), item('2', '12'), item('3', '13')];

  it('inserts first, next (after the first item) and last, and renumbers', () => {
    expect(ids(insertItem(list, item('9', '19'), 'first'))).toEqual(['9', '1', '2', '3']);
    expect(ids(insertItem(list, item('9', '19'), 'next'))).toEqual(['1', '9', '2', '3']);
    expect(ids(insertItem(list, item('9', '19'), 'last'))).toEqual(['1', '2', '3', '9']);
    expect(insertItem(list, item('9', '19'), 'next').map((i) => i.position)).toEqual([1, 2, 3, 4]);
  });

  it('moves an item for the same entry instead of duplicating it', () => {
    const out = insertItem(list, item('tmp:1', '13'), 'first');
    expect(out).toHaveLength(3);
    expect(out.map((i) => i.entry_id)).toEqual(['13', '11', '12']);
  });

  it('leaves out rows of a kind it does not play (`today`)', () => {
    const old = { ...item('4', null), kind: 'today' } as unknown as QueueItem;
    expect(ids(knownItems([...list, old]))).toEqual(['1', '2', '3']);
  });

  it('removes and reorders, ignoring unknown ids', () => {
    expect(ids(removeItem(list, '2'))).toEqual(['1', '3']);
    expect(ids(reorderItems(list, ['3', '99', '1']))).toEqual(['3', '1', '2']);
  });

  it('drops an entry from the queue when it is played, skipped or put in the library, not when it is held', () => {
    expect(dropFromQueues(list, '12', 'played')).toHaveLength(2);
    expect(dropFromQueues(list, '12', 'skipped')).toHaveLength(2);
    expect(dropFromQueues(list, '12', 'library')).toHaveLength(2);
    expect(dropFromQueues(list, '12', 'queued')).toHaveLength(3);
  });
});

describe('media store actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToastsStore.setState({ toasts: [] });
    useMediaStore.setState({ upNext: [item('1', '11'), item('2', '12')], watchLater: [], summary: null });
  });

  it('add is optimistic and swaps in the server item', async () => {
    vi.mocked(api.addToQueue).mockResolvedValue({ ...item('7', '13'), entry: null });
    const pending = useMediaStore.getState().add('up_next', 'episode', entry('13'), 'next');
    expect(useMediaStore.getState().upNext.map((i) => i.entry_id)).toEqual(['11', '13', '12']);
    await pending;
    expect(ids(useMediaStore.getState().upNext)).toEqual(['1', '7', '2']);
    expect(api.addToQueue).toHaveBeenCalledWith(expect.objectContaining({ queue: 'up_next', entry_id: '13', at: 'next' }));
  });

  it('clear empties the queue at once and Undo puts every item back in its order', async () => {
    vi.mocked(api.clearQueue).mockResolvedValue();
    vi.mocked(api.addToQueue).mockResolvedValue({ ...item('9', '11'), entry: null });
    vi.mocked(api.getQueue).mockResolvedValue([item('5', '11'), item('6', '12')]);
    await useMediaStore.getState().clear('up_next');
    expect(useMediaStore.getState().upNext).toEqual([]);
    expect(api.clearQueue).toHaveBeenCalledWith('up_next');
    const toast = useToastsStore.getState().toasts[0];
    expect(toast?.message).toBe('Up next cleared');
    toast?.onAction?.();
    await vi.waitFor(() => expect(ids(useMediaStore.getState().upNext)).toEqual(['5', '6']));
    expect(vi.mocked(api.addToQueue).mock.calls.map((c) => c[0].entry_id)).toEqual(['11', '12']);
  });

  it('clear puts the queue back and says so when the server refuses', async () => {
    vi.mocked(api.clearQueue).mockRejectedValue(new Error('no'));
    await useMediaStore.getState().clear('up_next');
    expect(ids(useMediaStore.getState().upNext)).toEqual(['1', '2']);
    expect(useToastsStore.getState().toasts[0]?.message).toBe('Could not clear Up next');
  });

  it('add rolls back and says so when the server refuses', async () => {
    vi.mocked(api.addToQueue).mockRejectedValue(new Error('no'));
    await useMediaStore.getState().add('up_next', 'episode', entry('13'), 'last');
    expect(ids(useMediaStore.getState().upNext)).toEqual(['1', '2']);
    expect(useToastsStore.getState().toasts[0]?.message).toMatch(/Up next/);
  });

  it('load drops a row of a kind it does not play', async () => {
    const old = { ...item('8', null), kind: 'today' } as unknown as QueueItem;
    vi.mocked(api.getQueue).mockResolvedValue([item('3', '13'), old]);
    await useMediaStore.getState().load('up_next');
    expect(ids(useMediaStore.getState().upNext)).toEqual(['3']);
  });

  it('remove and reorder roll back on failure', async () => {
    vi.mocked(api.removeFromQueue).mockRejectedValue(new Error('no'));
    await useMediaStore.getState().remove('1');
    expect(ids(useMediaStore.getState().upNext)).toEqual(['1', '2']);
    vi.mocked(api.reorderQueue).mockRejectedValue(new Error('no'));
    await useMediaStore.getState().reorder('up_next', ['2', '1']);
    expect(ids(useMediaStore.getState().upNext)).toEqual(['1', '2']);
  });

  it('setState takes a played entry out of Up next', async () => {
    vi.mocked(api.setMediaState).mockResolvedValue(undefined);
    await useMediaStore.getState().setState('11', 'played');
    expect(ids(useMediaStore.getState().upNext)).toEqual(['2']);
  });

  it('keeps the view state', () => {
    useMediaStore.getState().setListenView({ name: 'show', feedId: '4' });
    useMediaStore.getState().setWatchView({ name: 'video', entryId: '9' });
    expect(useMediaStore.getState().listenView).toEqual({ name: 'show', feedId: '4' });
    expect(useMediaStore.getState().watchView).toEqual({ name: 'video', entryId: '9' });
  });
});
