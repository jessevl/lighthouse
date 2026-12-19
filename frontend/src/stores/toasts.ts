/**
 * @file toasts.ts
 * @description The toasts on screen: a message and at most one action, usually Undo. Kept apart from Frameer's toast store because that one cannot pause its timer.
 * Used by: stores/entries, stores/feeds (Mark all read with Undo), ToastHost.
 */
import { create } from 'zustand';

/** How long an Undo toast stays. */
export const UNDO_TOAST_MS = 8000;

export interface Toast {
  id: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs: number;
}

interface ToastsState {
  toasts: Toast[];
  push: (toast: Omit<Toast, 'id' | 'durationMs'> & { durationMs?: number }) => string;
  dismiss: (id: string) => void;
}

let counter = 0;

export const useToastsStore = create<ToastsState>((set) => ({
  toasts: [],
  push: (toast) => {
    const id = `toast-${++counter}`;
    // One toast at a time: a new one replaces the last, so Undo always means the latest action.
    set({ toasts: [{ durationMs: UNDO_TOAST_MS, ...toast, id }] });
    return id;
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));

/** Show a message with an Undo that stays 8 seconds. */
export function toastUndo(message: string, onUndo: () => void): string {
  return useToastsStore.getState().push({ message, actionLabel: 'Undo', onAction: onUndo });
}
