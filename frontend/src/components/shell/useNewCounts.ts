/**
 * @file useNewCounts.ts
 * @description The "+N" chips: after a refresh, each folder that gained unread stories shows a +N beside its count for 4 s. Only a completed `refresh()` counts (focus refreshes and undos do not), and the first load is skipped.
 * Used by: ReadingPane (panes.tsx).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFeedsStore } from '@/stores/feeds';
import { isArticleFeed } from '@/lib/feed-kind';
import type { Category, Feed, FeedCounters } from '@/types/api';

export const NEW_CHIP_MS = 4000;

export interface CounterFolder {
  id: string;
  feedIds: string[];
}

/** +N per folder: how many more unread stories `next` has than `prev`. Folders that did not grow are left out. A missing `prev` (the first load) gives nothing. */
export function diffCounters(prev: FeedCounters | null | undefined, next: FeedCounters | null | undefined, folders: CounterFolder[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!prev || !next) return out;
  for (const folder of folders) {
    let gained = 0;
    for (const id of folder.feedIds) gained += Math.max(0, (next.unreads[id] ?? 0) - (prev.unreads[id] ?? 0));
    if (gained > 0) out[folder.id] = gained;
  }
  return out;
}

export function foldersOf(categories: Category[], feeds: Feed[]): CounterFolder[] {
  return categories.map((c) => ({ id: c.id, feedIds: feeds.filter((f) => isArticleFeed(f) && f.category?.id === c.id).map((f) => f.id) }));
}

/** The +N chips to show right now, by folder id. */
export function useNewCounts(): Record<string, number> {
  const refreshing = useFeedsStore((s) => s.refreshing);
  const lastRefreshedAt = useFeedsStore((s) => s.lastRefreshedAt);
  const baseline = useRef<FeedCounters | null>(null);
  const seen = useRef<number | null>(lastRefreshedAt);
  const [chips, setChips] = useState<Record<string, number>>({});

  // A refresh starts: remember the counters it starts from.
  useEffect(() => {
    if (refreshing) baseline.current = useFeedsStore.getState().counters;
  }, [refreshing]);

  // A refresh finished: diff against that start.
  useEffect(() => {
    if (lastRefreshedAt === null || lastRefreshedAt === seen.current) return;
    seen.current = lastRefreshedAt;
    const { counters, categories, feeds } = useFeedsStore.getState();
    const next = diffCounters(baseline.current, counters, foldersOf(categories, feeds));
    baseline.current = null;
    if (Object.keys(next).length === 0) return;
    setChips(next);
    const timer = window.setTimeout(() => setChips({}), NEW_CHIP_MS);
    return () => window.clearTimeout(timer);
  }, [lastRefreshedAt]);

  return useMemo(() => chips, [chips]);
}
