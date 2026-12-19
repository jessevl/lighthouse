/**
 * @file rules.ts
 * @description What Listen knows about each show's rules (feed_media): speed (for honest times), arrival, order, skips, downloads and the pane position. Loaded lazily per show, updated optimistically with a toast on failure, and the pane order is pushed into the media store so `useShows()` follows it.
 * Used by: ListenPane, UpNext, ShowPage, ManageShows.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { api } from '@/api/client';
import { useMediaStore } from '@/stores/media';
import { useToastsStore } from '@/stores/toasts';
import type { FeedMediaRules } from '@/types/api';

export const DEFAULT_RULES: FeedMediaRules = {
  arrival: 'new',
  play_order: 'newest',
  speed: 1,
  skip_intro: 0,
  skip_outro: 0,
  keep_downloads: 'latest2',
  skip_sponsors: true,
  allow_shorts: false,
  position: 0,
};

function say(message: string): void {
  useToastsStore.getState().push({ message, durationMs: 4000 });
}

interface RulesState {
  rules: Record<string, FeedMediaRules>;
  /** Fetch the rules of these shows once each. Positions found are given to the media store. */
  ensure: (feedIds: string[]) => Promise<void>;
  update: (feedId: string, partial: Partial<FeedMediaRules>) => Promise<void>;
  /** Save a new pane order: positions 1…n for the ids in order. */
  reorderShows: (ids: string[]) => Promise<void>;
}

const asked = new Set<string>();

export const useRulesStore = create<RulesState>((set, get) => ({
  rules: {},

  ensure: async (feedIds) => {
    const wanted = feedIds.filter((id) => !asked.has(id));
    if (!wanted.length) return;
    wanted.forEach((id) => asked.add(id));
    const found = await Promise.all(
      wanted.map(async (id) => {
        try {
          return [id, await api.getFeedMedia(id)] as const;
        } catch {
          asked.delete(id); // try again next time
          return null;
        }
      }),
    );
    const loaded = found.filter((f): f is readonly [string, FeedMediaRules] => f !== null);
    if (!loaded.length) return;
    set((s) => ({ rules: { ...s.rules, ...Object.fromEntries(loaded) } }));
    const media = useMediaStore.getState();
    const positions = { ...media.positions };
    // A position of 0 is "never ordered": leave it out so those shows keep their title order after the ordered ones.
    for (const [id, r] of loaded) if (r.position > 0) positions[id] = r.position;
    media.setPositions(positions);
  },

  update: async (feedId, partial) => {
    const before = get().rules[feedId] ?? DEFAULT_RULES;
    set((s) => ({ rules: { ...s.rules, [feedId]: { ...before, ...partial } } }));
    try {
      const saved = await api.updateFeedMedia(feedId, partial);
      if (saved && typeof saved === 'object') set((s) => ({ rules: { ...s.rules, [feedId]: { ...s.rules[feedId], ...saved } } }));
    } catch {
      set((s) => ({ rules: { ...s.rules, [feedId]: before } }));
      say('Could not save that setting');
    }
  },

  reorderShows: async (ids) => {
    const media = useMediaStore.getState();
    const beforePositions = media.positions;
    const beforeRules = get().rules;
    const next: Record<string, number> = {};
    ids.forEach((id, n) => {
      next[id] = n + 1;
    });
    media.setPositions({ ...beforePositions, ...next });
    set((s) => ({ rules: { ...s.rules, ...Object.fromEntries(ids.map((id) => [id, { ...(s.rules[id] ?? DEFAULT_RULES), position: next[id] }])) } }));
    const changed = ids.filter((id) => (beforePositions[id] ?? 0) !== next[id]);
    try {
      await Promise.all(changed.map((id) => api.updateFeedMedia(id, { position: next[id] })));
    } catch {
      useMediaStore.getState().setPositions(beforePositions);
      set({ rules: beforeRules });
      say('Could not save the new order');
    }
  },
}));

/** The speed a show plays at (1 until its rules are known). */
export function speedFor(rules: Record<string, FeedMediaRules>, feedId: string): number {
  return rules[feedId]?.speed ?? 1;
}

/** Load the rules of these shows when they appear. */
export function useEnsureRules(feedIds: string[]): void {
  const key = feedIds.join(',');
  useEffect(() => {
    void useRulesStore.getState().ensure(key ? key.split(',') : []);
  }, [key]);
}
