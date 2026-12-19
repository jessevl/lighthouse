/**
 * @file unsavedText.ts
 * @description Typed text not saved yet, by field: Settings' text rows hold a key here while their field differs from what is saved, and the Settings page asks before it is left (a route change, or closing the tab) while any key is held. One concern: which fields are dirty.
 * Used by: components/settings/unsavedText (Frameer's createUnsavedText), SettingsPage (the blocker).
 */
import { create } from 'zustand';

interface UnsavedTextState {
  dirty: ReadonlySet<string>;
  setDirty: (key: string, dirty: boolean) => void;
  clearDirty: (key: string) => void;
}

export const useUnsavedTextStore = create<UnsavedTextState>()((set) => ({
  dirty: new Set(),
  setDirty: (key, dirty) =>
    set((state) => {
      if (state.dirty.has(key) === dirty) return state;
      const next = new Set(state.dirty);
      if (dirty) next.add(key);
      else next.delete(key);
      return { dirty: next };
    }),
  clearDirty: (key) =>
    set((state) => {
      if (!state.dirty.has(key)) return state;
      const next = new Set(state.dirty);
      next.delete(key);
      return { dirty: next };
    }),
}));

/** Whether any typed text is waiting to be saved. */
export const hasUnsavedText = (): boolean => useUnsavedTextStore.getState().dirty.size > 0;
