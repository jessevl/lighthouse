/**
 * @file commonplace.ts
 * @description What the Commonplace shows right now: books or stories, a colour, the search text and the order. Kept for the session so leaving the view and coming back finds it as it was; the Feeds pane's Highlights row opens it on stories, the Books pane's on everything.
 * Used by: components/commonplace/CommonplaceView, the Books and Feeds panes.
 */
import { create } from 'zustand';
import type { HueName } from '@frameer/lib/hues';
import type { CommonplaceKind, CommonplaceSort } from '@/lib/commonplace';

interface CommonplaceState {
  kind: CommonplaceKind;
  hue: HueName | null;
  query: string;
  sort: CommonplaceSort;
  setKind: (kind: CommonplaceKind) => void;
  setHue: (hue: HueName | null) => void;
  setQuery: (query: string) => void;
  setSort: (sort: CommonplaceSort) => void;
  clear: () => void;
}

export const useCommonplaceStore = create<CommonplaceState>((set) => ({
  kind: 'all',
  hue: null,
  query: '',
  sort: 'newest',
  setKind: (kind) => set({ kind }),
  setHue: (hue) => set({ hue }),
  setQuery: (query) => set({ query }),
  setSort: (sort) => set({ sort }),
  clear: () => set({ kind: 'all', hue: null, query: '' }),
}));
