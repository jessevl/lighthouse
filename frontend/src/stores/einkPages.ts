/**
 * @file einkPages.ts
 * @description The page the e-ink list is on and how many there are, so the docked bar (desktop) and the header (phone) can show "1 / 9". The story list publishes it while it pages; nothing else writes it.
 * Used by: StoryList (publishes), DockedBar and PhoneHeader (read via EinkPageCount).
 */
import { create } from 'zustand';

interface EinkPagesState {
  /** 1-based, as shown. */
  page: number;
  /** 0 when no list is paging. */
  count: number;
  publish: (page: number, count: number) => void;
  clear: () => void;
}

export const useEinkPagesStore = create<EinkPagesState>((set) => ({
  page: 1,
  count: 0,
  publish: (page, count) => set((s) => (s.page === page && s.count === count ? s : { page, count })),
  clear: () => set({ page: 1, count: 0 }),
}));
