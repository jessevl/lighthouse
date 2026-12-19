/**
 * @file unsavedText.ts
 * @description Typed text not saved yet asks before the page is left: Frameer's settings kit hook (`createUnsavedText`) bound to Lighthouse's unsaved-text store, and the blocker the Settings page holds (a route change asks; closing the tab gets the browser's question).
 * Used by: the Settings pages and the kit's text rows on them, SettingsPage.
 */
import { useBlocker } from '@tanstack/react-router';
import { createUnsavedText } from '@frameer/settings/classes';
import { hasUnsavedText, useUnsavedTextStore } from '@/stores/unsavedText';

export const useUnsavedText = createUnsavedText(() => useUnsavedTextStore.getState());

/** Asks before leaving while typed text is not saved; staying keeps the page and the text. */
export function useUnsavedTextBlocker(): void {
  useBlocker({
    shouldBlockFn: () => hasUnsavedText() && !window.confirm('Leave without saving what you typed?'),
    enableBeforeUnload: hasUnsavedText,
  });
}
