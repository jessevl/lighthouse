/**
 * @file listOrder.ts
 * @description The story ids of the list on screen in the order it is read (a front page's lead first, then the time groups). The route publishes it; the triage keys and the bar's menu read it, so "above" and "below" mean what the person sees.
 * Used by: routes/_app.tsx, lib/triage.
 */
import { create } from 'zustand';

interface ListOrderState {
  ids: string[];
  set: (ids: string[]) => void;
}

export const useListOrderStore = create<ListOrderState>((set) => ({ ids: [], set: (ids) => set({ ids }) }));
