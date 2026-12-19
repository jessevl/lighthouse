/**
 * @file nowTabs.ts
 * @description Which tabs Now playing offers for an episode (Notes always; Chapters and Transcript where they exist) and the last pick, kept per device in localStorage (never the account).
 * Used by: NowPlaying, NowPlayingSheet, nowParts (the tab header).
 */
import { useDeferredValue, useState } from 'react';
import { KEYS } from '@/lib/storage-keys';

export type NowTab = 'notes' | 'chapters' | 'transcript';

const NOW_TABS: readonly NowTab[] = ['notes', 'chapters', 'transcript'];

/** The tabs an episode offers, in order: Notes always, then Chapters and Transcript where they exist. */
export function nowTabsFor(hasChapters: boolean, hasTranscript: boolean): NowTab[] {
  return ['notes', ...(hasChapters ? (['chapters'] as const) : []), ...(hasTranscript ? (['transcript'] as const) : [])];
}

/** The remembered tab if this episode offers it, else Notes. */
export function resolveNowTab(stored: string | null, tabs: readonly NowTab[]): NowTab {
  return NOW_TABS.find((t) => t === stored && tabs.includes(t)) ?? 'notes';
}

/** The tab Now playing shows, kept on this device (not in the account). */
export function useNowTab(tabs: readonly NowTab[]): [NowTab, (tab: NowTab) => void] {
  const [stored, setStored] = useState<string | null>(() => {
    try {
      return localStorage.getItem(KEYS.nowTab);
    } catch {
      return null;
    }
  });
  const pick = (tab: NowTab) => {
    setStored(tab);
    try {
      localStorage.setItem(KEYS.nowTab, tab);
    } catch {
      /* storage unavailable: the pick lasts for this view */
    }
  };
  return [resolveNowTab(stored, tabs), pick];
}


/**
 * The tab whose panel is drawn: a tick behind the pick. The pick (the pill) answers at once and the panel (the notes' HTML, the
 * chapter list, 1,600 transcript lines) is built as a low-priority render that yields to input, so opening Now playing paints its
 * shell and art first and no single task holds the thread. `'wait'` is the very first frame, before any panel exists.
 */
export function useDrawnTab(tab: NowTab): NowTab | 'wait' {
  return useDeferredValue<NowTab | 'wait'>(tab, 'wait');
}
