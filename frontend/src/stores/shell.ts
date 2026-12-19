/**
 * @file shell.ts
 * @description Desktop shell state kept on this device: whether the pane is collapsed (persisted), whether the floating pane is showing and how it opened, the content of the side panel slot.
 * Used by: usePane, the rail, the panes, the docked bar, the side panel.
 */
import type { ReactNode } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { KEYS } from '@/lib/storage-keys';

export interface SidePanelContent {
  /** Names the feature that owns the panel ('reading'), so its toggle can tell whether it is the one showing. */
  id?: string;
  /** Names the panel to screen readers and tests. */
  title: string;
  content: ReactNode;
  /** `wide`: about twice the usual width (a story's discussion). */
  size?: 'wide';
}

interface ShellState {
  /** The pane next to the rail is hidden (the pane shortcut toggles it). */
  paneCollapsed: boolean;
  /** The floating pane (compact windows, an open story, or a collapsed pane on a wide window) is showing. It starts closed. */
  floatingOpen: boolean;
  /** The floating pane was opened by hovering the rail (not by the shortcut or the rail button). Leaving closes it either way; this only tells the two apart. */
  floatingHover: boolean;
  sidePanel: SidePanelContent | null;

  setPaneCollapsed: (collapsed: boolean) => void;
  togglePane: () => void;
  toggleFloating: () => void;
  setFloatingOpen: (open: boolean) => void;
  /** Opens the floating pane because the pointer rests on the rail; a no-op when it is already open. */
  openPaneOnHover: () => void;
  /** Closes the floating pane after the pointer left it and the rail, however it was opened. */
  closePaneOnLeave: () => void;
  openSidePanel: (panel: SidePanelContent) => void;
  closeSidePanel: () => void;
}

export const useShellStore = create<ShellState>()(
  persist(
    (set) => ({
      paneCollapsed: false,
      floatingOpen: false,
      floatingHover: false,
      sidePanel: null,

      setPaneCollapsed: (paneCollapsed) => set({ paneCollapsed }),
      togglePane: () => set((s) => ({ paneCollapsed: !s.paneCollapsed })),
      toggleFloating: () => set((s) => ({ floatingOpen: !s.floatingOpen, floatingHover: false })),
      setFloatingOpen: (floatingOpen) => set({ floatingOpen, floatingHover: false }),
      openPaneOnHover: () => set((s) => (s.floatingOpen ? s : { floatingOpen: true, floatingHover: true })),
      closePaneOnLeave: () => set((s) => (s.floatingOpen ? { floatingOpen: false, floatingHover: false } : s)),
      openSidePanel: (sidePanel) => set({ sidePanel }),
      closeSidePanel: () => set({ sidePanel: null }),
    }),
    {
      name: KEYS.paneCollapsed,
      partialize: (s) => ({ paneCollapsed: s.paneCollapsed }),
    },
  ),
);

/** Side panel API for the reader, player, books and feeds WPs: `openSidePanel({ title, content })`, `closeSidePanel()`. */
export const openSidePanel = (panel: SidePanelContent) => useShellStore.getState().openSidePanel(panel);
export const closeSidePanel = () => useShellStore.getState().closeSidePanel();
/** Closes the panel only when `id` is the one showing (a feature leaving must not close another's panel). */
export const closeSidePanelIf = (id: string) => {
  if (useShellStore.getState().sidePanel?.id === id) useShellStore.getState().closeSidePanel();
};
/** Whether the panel `id` is showing, reactive. */
export const useSidePanelOpen = (id: string) => useShellStore((s) => s.sidePanel?.id === id);
