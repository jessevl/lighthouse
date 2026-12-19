/**
 * @file readerFlow.ts
 * @description What the open story's pages resolved to: pages or scroll, how many columns, and whether two fit.
 * The reading card reads it to show Columns and to label Auto ("Auto · 2").
 * Written by useArticlePagination, read by ReadingPanel.
 */
import { create } from 'zustand';

interface ReaderFlowState {
  paginated: boolean;
  resolvedColumns: 1 | 2;
  canUseTwoColumns: boolean;
  roomWidth: number;
  setFlow: (flow: { paginated: boolean; resolvedColumns: 1 | 2; canUseTwoColumns: boolean; roomWidth: number }) => void;
}

export const useReaderFlowStore = create<ReaderFlowState>()((set) => ({
  paginated: false,
  resolvedColumns: 1,
  canUseTwoColumns: false,
  roomWidth: 0,
  setFlow: (flow) => set((state) => (
    state.paginated === flow.paginated
      && state.resolvedColumns === flow.resolvedColumns
      && state.canUseTwoColumns === flow.canUseTwoColumns
      && state.roomWidth === flow.roomWidth
      ? state
      : flow
  )),
}));
