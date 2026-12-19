/**
 * Hues Store
 * The hue (one of the ten Drift hue names) a feed or folder (category) is tinted with. The API stores no colour for
 * feeds or categories, so it lives client-side, keyed by id, until a server column follows.
 * An id without a stored hue gets a deterministic default derived from the id, so the same feed always looks the same.
 */

import { hashId } from '@/lib/id-hash';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { hueAt, type HueName } from '@frameer/lib/hues';
import { KEYS } from '@/lib/storage-keys';

interface HuesState {
  feedHues: Record<string, HueName>;
  folderHues: Record<string, HueName>;
  setFeedHue: (feedId: string, hue: HueName) => void;
  setFolderHue: (folderId: string, hue: HueName) => void;
}

/** The hue of an id with nothing stored: the ten hues in their fixed order, by id. */
export function defaultHue(id: string): HueName {
  return hueAt(hashId(id));
}

export const useHuesStore = create<HuesState>()(
  persist(
    (set) => ({
      feedHues: {},
      folderHues: {},
      setFeedHue: (feedId, hue) => set((s) => ({ feedHues: { ...s.feedHues, [feedId]: hue } })),
      setFolderHue: (folderId, hue) => set((s) => ({ folderHues: { ...s.folderHues, [folderId]: hue } })),
    }),
    {
      name: KEYS.hues,
      partialize: (s) => ({ feedHues: s.feedHues, folderHues: s.folderHues }),
    },
  ),
);

/** The hue of a feed: the stored one, else the default for its id. */
export function useFeedHue(feedId: string): HueName {
  return useHuesStore((s) => s.feedHues[feedId]) ?? defaultHue(feedId);
}

/** The hue of a folder (category): the stored one, else the default for its id. */
export function useFolderHue(folderId: string): HueName {
  return useHuesStore((s) => s.folderHues[folderId]) ?? defaultHue(folderId);
}
