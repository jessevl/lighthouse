/**
 * @file editionMenu.ts
 * @description Whether Today's section menu is open. It is its own store because the pill that opens it lives in Today's bar on the desktop and in the phone header on the phone, while the cover's "N more sections" row opens it from the page.
 * Used by: components/edition (EditionView, EditionSectionPill).
 */
import { create } from 'zustand';

interface EditionMenuState {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const useEditionMenuStore = create<EditionMenuState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
