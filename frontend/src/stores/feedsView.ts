/**
 * @file feedsView.ts
 * @description What the Feeds view shows: which tab (Feeds or Folders), which filter of the Feeds tab (All, Problems, Paused), the filter field's text, and which feed the side panel is editing. Also whether the phone's Reorder folders sheet is open. Lives apart from the view so the docked bar's segments and the panel read the same state. Not persisted.
 * Used by: FeedsView, FeedsBar, FeedPanel, panes.
 */
import { create } from 'zustand';

export type FeedsTab = 'feeds' | 'folders';
export type FeedsFilter = 'all' | 'problems' | 'paused';

interface FeedsViewState {
  tab: FeedsTab;
  filter: FeedsFilter;
  /** The feed the side panel edits; null when it is closed. */
  panelFeedId: string | null;
  /** The Feeds tab's filter field: matches title, URL and folder. */
  query: string;
  /** The phone's Reorder folders sheet. */
  reorderOpen: boolean;
  setTab: (tab: FeedsTab) => void;
  setFilter: (filter: FeedsFilter) => void;
  setPanelFeedId: (id: string | null) => void;
  setQuery: (query: string) => void;
  setReorderOpen: (open: boolean) => void;
}

export const useFeedsViewStore = create<FeedsViewState>((set) => ({
  tab: 'feeds',
  filter: 'all',
  panelFeedId: null,
  query: '',
  reorderOpen: false,
  setTab: (tab) => set({ tab }),
  setFilter: (filter) => set({ filter }),
  setPanelFeedId: (panelFeedId) => set({ panelFeedId }),
  setQuery: (query) => set({ query }),
  setReorderOpen: (reorderOpen) => set({ reorderOpen }),
}));

/** Opens the phone's Reorder folders sheet (the folder menu's "Reorder folders" item). */
export function openFolderReorder() {
  useFeedsViewStore.getState().setReorderOpen(true);
}
