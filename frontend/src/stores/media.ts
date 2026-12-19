/**
 * @file media.ts
 * @description Listen and Watch state: Up next and Watch later (the server's queue_items, shared by every device), the Listen and Watch badge counts, the view each section is showing, and the order of shows and channels. Every action is optimistic with a rollback and a toast on failure. Not persisted: the server is the source of truth.
 * The queue reducers (`insertItem`, `removeItem`, `reorderItems`, `dropFromQueues`, `knownItems`) are pure and exported for tests.
 * Used by: lib/player/api (enqueue), components/listen, components/watch, components/player, stores/feeds (show and channel order).
 */
import { create } from 'zustand';
import { api } from '@/api/client';
import type { Entry, MediaState, MediaSummary, QueueItem, QueueKind, QueueName } from '@/types/api';
import { toastUndo, useToastsStore } from './toasts';
import { isTempId, nextTempId } from '@/lib/temp-id';

export type ListenViewName = 'upnext' | 'new' | 'downloaded' | 'history' | 'show' | 'now';
/** `tv` is Live broadcasts' guide page, `tvplay` its player page. */
export type WatchViewName = 'new' | 'later' | 'history' | 'channel' | 'video' | 'tv' | 'tvplay' | 'search';

export interface ListenView {
  name: ListenViewName;
  feedId?: string;
}
export interface WatchView {
  name: WatchViewName;
  feedId?: string;
  entryId?: string;
  /** The query of the Search YouTube page. */
  query?: string;
}

export type QueuePlace = 'first' | 'next' | 'last';

/** The states that take an entry out of both queues (and the server does the same). */
const LEAVES_QUEUES: ReadonlySet<MediaState> = new Set(['skipped', 'library', 'played']);

export const queueKey = (queue: QueueName): 'upNext' | 'watchLater' => (queue === 'up_next' ? 'upNext' : 'watchLater');

/** Whether two items are the same thing: the same entry. */
const same = (a: Pick<QueueItem, 'entry_id'>, b: Pick<QueueItem, 'entry_id'>): boolean => a.entry_id != null && a.entry_id === b.entry_id;

/** The kinds this client plays. A row of another kind (from a newer server) is left out of the list. */
const KNOWN_KINDS: ReadonlySet<string> = new Set<QueueKind>(['episode', 'story', 'video']);
export const knownItems = (items: readonly QueueItem[]): QueueItem[] => items.filter((i) => KNOWN_KINDS.has(i.kind));

/** Put `item` in the list: an existing copy of it moves instead of duplicating. `next` lands right after the first item. */
export function insertItem(items: QueueItem[], item: QueueItem, at: QueuePlace): QueueItem[] {
  const rest = items.filter((i) => !same(i, item));
  const index = at === 'first' ? 0 : at === 'next' ? Math.min(1, rest.length) : rest.length;
  const next = [...rest.slice(0, index), item, ...rest.slice(index)];
  return next.map((i, n) => ({ ...i, position: n + 1 }));
}

export function removeItem(items: QueueItem[], id: string): QueueItem[] {
  return items.filter((i) => i.id !== id);
}

/** The list in the order of `ids`; ids that are not in the list are ignored, items not named keep their order at the end. */
export function reorderItems(items: QueueItem[], ids: string[]): QueueItem[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const named = ids.map((id) => byId.get(id)).filter((i): i is QueueItem => !!i);
  const namedIds = new Set(named.map((i) => i.id));
  return [...named, ...items.filter((i) => !namedIds.has(i.id))].map((i, n) => ({ ...i, position: n + 1 }));
}

/** Entries that are played, skipped or put in the library leave the queue. */
export function dropFromQueues(items: QueueItem[], entryId: string, state: MediaState): QueueItem[] {
  return LEAVES_QUEUES.has(state) ? items.filter((i) => i.entry_id !== entryId) : items;
}

const PLAY_ORDER = (a: QueueItem, b: QueueItem) => a.position - b.position || a.id.localeCompare(b.id);

function say(message: string): void {
  useToastsStore.getState().push({ message, durationMs: 4000 });
}

/** Temp ids removed before their add came back: the removal goes to the server when the id is known. */
const removedEarly = new Set<string>();

/** A client-side id for an item the server has not numbered yet (always negative). */

interface MediaState_ {
  upNext: QueueItem[];
  watchLater: QueueItem[];
  summary: MediaSummary | null;
  /** feed_media.position per show or channel, once known (pane order). */
  positions: Record<string, number>;
  listenView: ListenView;
  watchView: WatchView;

  load: (queue: QueueName) => Promise<void>;
  refreshSummary: () => Promise<void>;
  add: (queue: QueueName, kind: QueueKind, entry: Entry, at: QueuePlace) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Empties a queue, with an Undo that puts every item back in its order. */
  clear: (queue: QueueName) => Promise<void>;
  reorder: (queue: QueueName, ids: string[]) => Promise<void>;
  setState: (entryId: string, state: MediaState) => Promise<void>;
  setPositions: (positions: Record<string, number>) => void;
  setListenView: (view: ListenView) => void;
  setWatchView: (view: WatchView) => void;
}

export const useMediaStore = create<MediaState_>((set, get) => ({
  upNext: [],
  watchLater: [],
  summary: null,
  positions: {},
  listenView: { name: 'upnext' },
  watchView: { name: 'new' },

  load: async (queue) => {
    try {
      const items = knownItems(await api.getQueue(queue)).sort(PLAY_ORDER);
      set({ [queueKey(queue)]: items } as Partial<MediaState_>);
    } catch {
      /* offline or the server is old: keep what is on screen */
    }
  },

  refreshSummary: async () => {
    try {
      set({ summary: await api.getMediaSummary() });
    } catch {
      /* the counts stay as they were */
    }
  },

  add: async (queue, kind, entry, at) => {
    const key = queueKey(queue);
    const before = get()[key];
    const draft: QueueItem = {
      id: nextTempId(),
      queue,
      kind,
      entry_id: entry.id,
      ref: '',
      title: entry.title,
      position: 0,
      added_at: Date.now(),
      entry,
    };
    set({ [key]: insertItem(before, draft, at) } as Partial<MediaState_>);
    try {
      const saved = await api.addToQueue({ queue, kind, entry_id: entry.id, title: entry.title, at });
      if (removedEarly.delete(draft.id)) {
        void api.removeFromQueue(saved.id).catch(() => undefined);
      } else {
        set((s) => ({ [key]: s[key].map((i) => (i.id === draft.id ? { ...saved, entry: saved.entry ?? entry } : i)) }) as Partial<MediaState_>);
      }
      void get().refreshSummary();
    } catch {
      set({ [key]: before } as Partial<MediaState_>);
      say(queue === 'up_next' ? 'Could not add that to Up next' : 'Could not add that to Watch later');
    }
  },

  remove: async (id) => {
    const { upNext, watchLater } = get();
    set({ upNext: removeItem(upNext, id), watchLater: removeItem(watchLater, id) });
    if (isTempId(id)) {
      removedEarly.add(id); // its add is still on the way: the removal follows it
      return;
    }
    try {
      await api.removeFromQueue(id);
      void get().refreshSummary();
    } catch {
      set({ upNext, watchLater });
      say('Could not remove that');
    }
  },

  clear: async (queue) => {
    const key = queueKey(queue);
    const before = get()[key].filter((i) => !isTempId(i.id));
    if (before.length === 0) return;
    set({ [key]: [] } as Partial<MediaState_>);
    try {
      await api.clearQueue(queue);
      void get().refreshSummary();
    } catch {
      set({ [key]: before } as Partial<MediaState_>);
      say(queue === 'up_next' ? 'Could not clear Up next' : 'Could not clear Watch later');
      return;
    }
    toastUndo(queue === 'up_next' ? 'Up next cleared' : 'Watch later cleared', () => {
      void (async () => {
        try {
          // One at a time, so they come back in their order.
          for (const i of before) await api.addToQueue({ queue, kind: i.kind, entry_id: i.entry_id ?? undefined, ref: i.ref || undefined, title: i.title || undefined, at: 'last' });
        } catch {
          say('Could not put everything back');
        }
        await get().load(queue);
        void get().refreshSummary();
      })();
    });
  },

  reorder: async (queue, ids) => {
    const key = queueKey(queue);
    const before = get()[key];
    set({ [key]: reorderItems(before, ids) } as Partial<MediaState_>);
    const real = ids.filter((id) => !isTempId(id));
    try {
      await api.reorderQueue(queue, real);
    } catch {
      set({ [key]: before } as Partial<MediaState_>);
      say('Could not save the new order');
    }
  },

  setState: async (entryId, state) => {
    const { upNext, watchLater } = get();
    set({ upNext: dropFromQueues(upNext, entryId, state), watchLater: dropFromQueues(watchLater, entryId, state) });
    try {
      await api.setMediaState(entryId, state);
      void get().refreshSummary();
    } catch {
      set({ upNext, watchLater });
      say('Could not save that');
    }
  },

  setPositions: (positions) => set({ positions }),
  setListenView: (view) => set({ listenView: view }),
  setWatchView: (view) => set({ watchView: view }),
}));
