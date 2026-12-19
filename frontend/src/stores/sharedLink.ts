/**
 * @file sharedLink.ts
 * @description The link that was shared to the app, waiting for the person's choice (Read later or Follow). Set by the launch handler; the ShareLinkDialog reads and clears it.
 * Used by: routes/_app.tsx, ShareLinkDialog.
 */
import { create } from 'zustand';

interface SharedLinkState {
  url: string | null;
  open: (url: string) => void;
  close: () => void;
}

export const useSharedLinkStore = create<SharedLinkState>((set) => ({ url: null, open: (url) => set({ url }), close: () => set({ url: null }) }));
