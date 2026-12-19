/**
 * @file usePlayerExtras.ts
 * @description What the band and Now playing add to the player state for a story read aloud (the paragraph being spoken), and the two jumps out of the band: Open story and Back to video.
 * Used by: Band, PhoneCapsule, NowPlaying.
 */
import { useMemo } from 'react';
import { useEntriesStore } from '@/stores/entries';
import { useMediaStore } from '@/stores/media';
import { useTTSStore } from '@/stores/tts';
import type { Entry } from '@/types/api';

export interface PlayerExtras {
  paragraph: { at: number; of: number } | null;
  /** The voice has the first passage ready. */
  ready: boolean;
}

export function usePlayerExtras(active: boolean): PlayerExtras {
  // Primitives and stable references only: a selector that builds a new object every time would re-render forever.
  const passages = useTTSStore((s) => s.pendingPassages.length);
  const at = useTTSStore((s) => s.currentChunkIndex);
  const ready = useTTSStore((s) => s.chunks.length > 0);
  return useMemo(
    (): PlayerExtras => ({
      paragraph: active && passages > 0 && at >= 0 ? { at: at + 1, of: passages } : null,
      ready,
    }),
    [active, passages, at, ready],
  );
}

/** Opens the story in the reader. */
export function openStory(entry: Entry | null): void {
  if (entry) useEntriesStore.getState().selectEntry(entry);
}

/** Back to the video page in Watch. */
export function backToVideo(entry: Entry | null): void {
  if (!entry) return;
  useEntriesStore.getState().setFilter({ mediaType: 'watch', feedId: null, categoryId: null, starred: false, status: 'all' });
  useMediaStore.getState().setWatchView({ name: 'video', entryId: entry.id, feedId: entry.feed_id });
}
