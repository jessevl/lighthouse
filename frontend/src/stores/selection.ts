/**
 * @file selection.ts
 * @description Which stories of the list are picked for a bulk action. Ctrl/Cmd-click toggles one, Shift-click picks the range from the anchor in the order the list shows, long-press on touch starts it. The selection belongs to the view: it is cleared when the view changes (see clear on filter change in EntryList).
 * Used by: StoryList, EntryCard, SelectionPill.
 */
import { create } from 'zustand';

interface SelectionState {
  selectedIds: Set<string>;
  /** The last row picked on its own; a range extends from here. */
  anchorId: string | null;
  toggle: (id: string) => void;
  /** Pick every row between the anchor and `toId` (inclusive) in `orderedIds`. Without an anchor it picks just `toId`. */
  selectRange: (toId: string, orderedIds: readonly string[]) => void;
  selectAll: (ids: readonly string[]) => void;
  clear: () => void;
}

export const useSelectionStore = create<SelectionState>((set, get) => ({
  selectedIds: new Set(),
  anchorId: null,

  toggle: (id) =>
    set((state) => {
      const next = new Set(state.selectedIds);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { selectedIds: next, anchorId: next.has(id) ? id : next.size > 0 ? state.anchorId : null };
    }),

  selectRange: (toId, orderedIds) => {
    const { anchorId, selectedIds } = get();
    const to = orderedIds.indexOf(toId);
    const from = anchorId == null ? -1 : orderedIds.indexOf(anchorId);
    if (to < 0) return;
    if (from < 0) {
      set({ selectedIds: new Set([...selectedIds, toId]), anchorId: toId });
      return;
    }
    const [lo, hi] = from <= to ? [from, to] : [to, from];
    set({ selectedIds: new Set([...selectedIds, ...orderedIds.slice(lo, hi + 1)]) });
  },

  selectAll: (ids) => set({ selectedIds: new Set(ids), anchorId: ids[0] ?? null }),

  clear: () => {
    if (get().selectedIds.size === 0 && get().anchorId == null) return;
    set({ selectedIds: new Set(), anchorId: null });
  },
}));
