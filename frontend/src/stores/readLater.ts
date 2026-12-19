/**
 * @file readLater.ts
 * @description Read later is the server `starred` flag (it syncs to every device) plus a copy of each story on every device. This store holds which stories are kept, the server's total, and the changes still in flight; it sets the flag, patches `entry.starred` everywhere at once, saves or drops the copy, syncs with the server and clears a story once it is read (Remove once read).
 * Public API: `useReadLaterStore` (actions `toggle`, `setMany`, `noteEntries`, `sync`, `initRemoveOnRead`), `useIsReadLater(id)`, `useReadLaterCount()`.
 * Used by: lib/read-later.ts (facade), stores/entries.ts, routes/__root.tsx, lib/read-later-migration.ts.
 * Imports between this store and stores/entries are used at call time only.
 */
import { create } from 'zustand';
import { api } from '@/api/client';
import type { Entry } from '@/types/api';
import {
  copyIds,
  hasCopy,
  notifyReadLaterChanged,
  removeCopy,
  saveCopy,
  useCopies,
} from '@/lib/offline/read-later-copies';
import { dequeue, enqueue, getQueuedStarred } from '@/lib/offline/sync-queue';
import { FINISHED_AT, STORY_PROGRESS_CHANGED, getStoryProgress } from '@/lib/story-progress';
import { markApiSuccess } from './connectivity';
import { useEntriesStore } from './entries';
import { useSettingsStore } from './settings';

/** How many copies one sync makes (the newest by `published_at`). */
export const READ_LATER_COPY_CAP = 100;
/** The most stories one sync asks the server for. */
export const READ_LATER_SYNC_LIMIT = 500;

/** An entry to keep: only the id is required (a copy is saved when the rest is there too). */
export type ReadLaterTarget = Pick<Entry, 'id'> & Partial<Entry>;

export interface ReadLaterSyncResult {
  /** The server's count of starred stories. */
  total: number;
  /** The newest starred ids the server returned (at most 500). */
  ids: string[];
  /** Whether `ids` is every starred story. */
  complete: boolean;
  copied: number;
  removed: number;
}

interface ReadLaterState {
  /** Ids of kept stories (the server flag, as far as this device knows). */
  kept: Set<string>;
  /** The server's total from the last sync; null until one ran. */
  total: number | null;
  /** Ids whose change is still being sent. */
  pending: Set<string>;

  /** Server truth for `starred`, from entries that were just fetched. Ids with a change in flight or queued are left alone. */
  noteEntries: (entries: Pick<Entry, 'id' | 'starred'>[]) => void;
  /** Keeps or drops one story. Resolves to whether it is kept now. */
  toggle: (entry: ReadLaterTarget) => Promise<boolean>;
  /** Keeps or drops these stories (optimistic: the UI flips before the server answers; offline the change is queued). */
  setMany: (entries: ReadLaterTarget[], on: boolean) => Promise<void>;
  /** Syncs with the server. Resolves to null when offline or when the request failed. */
  sync: (options?: { copyCap?: number }) => Promise<ReadLaterSyncResult | null>;
  /** Starts Remove once read. Returns the cleanup. */
  initRemoveOnRead: () => () => void;
}

const isOnline = () => typeof navigator === 'undefined' || navigator.onLine;

/** A full entry (not just an id) can be copied. */
const isFull = (e: ReadLaterTarget): e is Entry => typeof e.title === 'string' && e.title.length > 0;

let syncing: Promise<ReadLaterSyncResult | null> | null = null;

export const useReadLaterStore = create<ReadLaterState>((set, get) => ({
  kept: new Set(copyIds()),
  total: null,
  pending: new Set(),

  noteEntries: (entries) => {
    const { kept, pending } = get();
    let next: Set<string> | null = null;
    for (const entry of entries) {
      if (pending.has(entry.id) || getQueuedStarred(entry.id) !== null) continue;
      const on = Boolean(entry.starred);
      if (on === (next ?? kept).has(entry.id)) continue;
      next ??= new Set(kept);
      if (on) next.add(entry.id);
      else next.delete(entry.id);
    }
    if (next) set({ kept: next });
  },

  toggle: async (entry) => {
    const on = !get().kept.has(entry.id);
    await get().setMany([entry], on);
    return on;
  },

  setMany: async (entries, on) => {
    const wanted = entries.filter((e, i) => entries.findIndex((o) => o.id === e.id) === i);
    if (wanted.length === 0) return;
    const ids = wanted.map((e) => e.id);

    // 1. Optimistic: the flag flips everywhere at once.
    set((state) => {
      const kept = new Set(state.kept);
      const pending = new Set(state.pending);
      let total = state.total;
      for (const id of ids) {
        if (kept.has(id) !== on && total !== null) total = Math.max(0, total + (on ? 1 : -1));
        if (on) kept.add(id);
        else kept.delete(id);
        pending.add(id);
      }
      return { kept, pending, total };
    });
    useEntriesStore.getState().patchStarred(ids, on);

    // 2. The server flag, or the queue. A queued change for the story is replaced (last write wins).
    await Promise.all(
      wanted.map(async (entry) => {
        const queue = () =>
          enqueue({ id: `bookmark-${entry.id}`, type: 'set-bookmark', payload: { entryId: entry.id, starred: on } });
        if (!isOnline()) {
          queue();
          return;
        }
        try {
          await api.setBookmark(entry.id, on);
          dequeue(`bookmark-${entry.id}`);
          markApiSuccess();
        } catch (error) {
          queue();
          console.error('Failed to set Read later:', error);
        }
      }),
    );

    // 3. The copies. An insecure context (no Cache API) throws: the flag stays set, the copy is skipped.
    await Promise.all(
      wanted.map(async (entry) => {
        try {
          if (on) {
            if (isFull(entry)) await saveCopy(entry);
          } else {
            await removeCopy(entry.id);
          }
        } catch {
          /* no copy on this device */
        }
      }),
    );

    set((state) => {
      const pending = new Set(state.pending);
      for (const id of ids) pending.delete(id);
      return { pending };
    });
    notifyReadLaterChanged();
  },

  sync: (options) => {
    if (syncing) return syncing;
    const copyCap = options?.copyCap ?? READ_LATER_COPY_CAP;
    syncing = (async () => {
      if (!isOnline()) return null;
      let response;
      try {
        response = await api.getEntries({
          starred: true,
          limit: READ_LATER_SYNC_LIMIT,
          order: 'published_at',
          direction: 'desc',
          kind: 'articles',
        });
      } catch {
        return null;
      }
      markApiSuccess();

      const complete = response.entries.length >= response.total;
      const serverIds = response.entries.map((e) => e.id);
      // A change not sent yet is what the user wants, so it wins over the server's answer.
      const held = (id: string) => get().pending.has(id) || getQueuedStarred(id) !== null;
      const kept = new Set<string>(serverIds.filter((id) => !held(id)));
      for (const id of get().kept) {
        if (held(id) || !complete) kept.add(id);
      }
      set({ kept, total: response.total });

      // Copies: the newest starred stories without one (up to the cap), then drop copies that are no longer kept.
      let copied = 0;
      for (const entry of response.entries) {
        if (copied >= copyCap) break;
        if (hasCopy(entry.id) || !kept.has(entry.id)) continue;
        try {
          await saveCopy(entry);
          copied += 1;
        } catch {
          break; // no Cache API here: stop trying
        }
      }
      let removed = 0;
      if (complete) {
        for (const id of copyIds()) {
          if (kept.has(id) || getQueuedStarred(id) === true) continue;
          await removeCopy(id);
          removed += 1;
        }
      }
      if (copied > 0 || removed > 0) notifyReadLaterChanged();
      return { total: response.total, ids: serverIds, complete, copied, removed };
    })().finally(() => {
      syncing = null;
    });
    return syncing;
  },

  initRemoveOnRead: () => {
    // The progress record each kept story had when we last looked: only a record that changed since can be a new finish.
    const seen = new Map<string, string>();
    const stamp = (id: string) => {
      const record = getStoryProgress(id);
      return record ? `${record.updatedAt}:${record.fraction >= FINISHED_AT}` : '';
    };
    const look = (id: string) => seen.set(id, stamp(id));
    for (const id of get().kept) look(id);

    const onProgress = () => {
      const on = useSettingsStore.getState().readLaterRemoveOnRead;
      const finished: string[] = [];
      for (const id of get().kept) {
        const record = getStoryProgress(id);
        const before = seen.get(id);
        if (on && before !== undefined && record && record.fraction >= FINISHED_AT && stamp(id) !== before) {
          finished.push(id);
        }
        look(id);
      }
      if (finished.length > 0) void get().setMany(finished.map((id) => ({ id })), false);
    };
    const unsubscribe = useReadLaterStore.subscribe((state, prev) => {
      if (state.kept === prev.kept) return;
      for (const id of state.kept) if (!seen.has(id)) look(id);
    });
    window.addEventListener(STORY_PROGRESS_CHANGED, onProgress);
    return () => {
      window.removeEventListener(STORY_PROGRESS_CHANGED, onProgress);
      unsubscribe();
    };
  },
}));

/** Whether the story is in Read later. Reactive. */
export function useIsReadLater(entryId: string): boolean {
  return useReadLaterStore((s) => s.kept.has(entryId));
}

/** How many stories are in Read later: the server total from the last sync, else the copies on this device (also offline). */
export function useReadLaterCount(): number {
  const total = useReadLaterStore((s) => s.total);
  const copies = useCopies().length;
  return total ?? copies;
}
