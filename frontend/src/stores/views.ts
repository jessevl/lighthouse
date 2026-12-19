/**
 * @file views.ts
 * @description Saved views (searches kept under Views in the Feeds pane): the list from the server, their unread counts, and create, rename, delete and reorder. Changes show at once and are sent after; a failed one puts the list back. A view's count asks the server for its unread stories (limit 1) and is refreshed when the feed counters change.
 * Used by: the Feeds pane, the search palette (Save as view), MenusHost (rename, delete).
 */
import { create } from 'zustand';
import { api } from '@/api/client';
import { filterParams, parseSearch } from '@/lib/search-filters';
import { toFtsQuery } from '@/lib/search-query';
import { useFeedsStore } from '@/stores/feeds';
import type { SavedView } from '@/types/api';

interface ViewsState {
  views: SavedView[];
  /** Unread stories per view id; absent until counted. */
  counts: Record<string, number>;
  loaded: boolean;
  fetchViews: () => Promise<void>;
  fetchCounts: () => Promise<void>;
  createView: (name: string, query: string) => Promise<SavedView>;
  renameView: (id: string, name: string) => Promise<void>;
  deleteView: (id: string) => Promise<void>;
  reorderViews: (ids: string[]) => Promise<void>;
}

export const useViewsStore = create<ViewsState>((set, get) => ({
  views: [],
  counts: {},
  loaded: false,
  fetchViews: async () => {
    try {
      const views = await api.getViews();
      set({ views, loaded: true });
      void get().fetchCounts();
    } catch {
      set({ loaded: true });
    }
  },
  fetchCounts: async () => {
    const { feeds, categories } = useFeedsStore.getState();
    const entries = await Promise.all(
      get().views.map(async (v): Promise<[string, number] | null> => {
        const parsed = parseSearch(v.query, feeds, categories);
        const params = { ...filterParams(parsed), status: 'unread' as const, kind: 'articles', limit: 1, ...(toFtsQuery(parsed.text) ? { search: toFtsQuery(parsed.text) } : {}) };
        try {
          return [v.id, (await api.getEntries(params)).total];
        } catch {
          return null;
        }
      }),
    );
    set({ counts: Object.fromEntries(entries.filter((e): e is [string, number] => e !== null)) });
  },
  createView: async (name, query) => {
    const view = await api.createView(name, query);
    set((s) => ({ views: [...s.views, view] }));
    void get().fetchCounts();
    return view;
  },
  renameView: async (id, name) => {
    const before = get().views;
    set({ views: before.map((v) => (v.id === id ? { ...v, name } : v)) });
    try {
      await api.updateView(id, { name });
    } catch {
      set({ views: before });
    }
  },
  deleteView: async (id) => {
    const before = get().views;
    set({ views: before.filter((v) => v.id !== id) });
    try {
      await api.deleteView(id);
    } catch {
      set({ views: before });
    }
  },
  reorderViews: async (ids) => {
    const before = get().views;
    const byId = new Map(before.map((v) => [v.id, v]));
    set({ views: ids.flatMap((id, i) => { const v = byId.get(id); return v ? [{ ...v, position: i }] : []; }) });
    try {
      await api.orderViews(ids);
    } catch {
      set({ views: before });
    }
  },
}));
