/**
 * @file watch-new.ts
 * @description The videos waiting in New, shared by the grid, the pane (which channels have something new) and the phone tab. Loaded on demand; the grid removes tiles optimistically when you put a video in Watch later, skip it or mark everything seen, and puts them back if the server refuses.
 * Used by: NewGrid, WatchPane, WatchView.
 */
import { create } from 'zustand';
import { api } from '@/api/client';
import type { Entry } from '@/types/api';

/** When a video reached New, in ms: the server's `arrived_at`, else its publish date. */
export function arrivalOf(entry: Pick<Entry, 'arrived_at' | 'published_at' | 'created_at'>): number {
  if (entry.arrived_at) return entry.arrived_at;
  const t = Date.parse(entry.published_at) || Date.parse(entry.created_at);
  return Number.isFinite(t) ? t : 0;
}

/** Newest first. */
export const newestFirst = (a: Entry, b: Entry): number => arrivalOf(b) - arrivalOf(a) || b.id.localeCompare(a.id);

/** How many videos each channel has waiting. */
export function countByFeed(entries: Entry[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of entries) out[e.feed_id] = (out[e.feed_id] ?? 0) + 1;
  return out;
}

interface WatchNewState {
  entries: Entry[];
  loaded: boolean;
  error: boolean;
  load: () => Promise<void>;
  remove: (ids: string[]) => Entry[];
  restore: (entries: Entry[]) => void;
}

export const useWatchNew = create<WatchNewState>((set, get) => ({
  entries: [],
  loaded: false,
  error: false,
  load: async () => {
    try {
      const res = await api.getEntries({ kind: 'channel', media_state: 'new', order: 'published_at', direction: 'desc', limit: 200 });
      set({ entries: [...res.entries].sort(newestFirst), loaded: true, error: false });
    } catch {
      set({ loaded: true, error: get().entries.length === 0 });
    }
  },
  remove: (ids) => {
    const gone = new Set(ids);
    const removed = get().entries.filter((e) => gone.has(e.id));
    set({ entries: get().entries.filter((e) => !gone.has(e.id)) });
    return removed;
  },
  restore: (entries) => set({ entries: [...get().entries, ...entries.filter((e) => !get().entries.some((x) => x.id === e.id))].sort(newestFirst) }),
}));
