/**
 * @file useSyncMark.ts
 * @description The sync dot's state and words from the app's facts: feeds being fetched, the offline queue being sent or holding read marks, a failed fetch, whether the app is offline, and the hour. One place, so every dot (pane heading, bars, phone header) agrees.
 *
 * Used by: SyncStatus.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useFeedsStore } from '@/stores/feeds';
import { isArticleFeed } from '@/lib/feed-kind';
import { useEffectiveOfflineState } from '@/hooks/useEffectiveOfflineState';
import { useRefresh } from '@/hooks/useRefresh';
import { getSyncQueueLength, isFlushingSyncQueue, subscribeSyncFlushing, subscribeSyncQueue } from '@/lib/offline/sync-queue';
import { syncMarkOf, syncMarkText, type SyncMark } from '@/lib/pictures/syncMark';

const hourNow = () => {
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60;
};

export interface SyncMarkInfo {
  state: SyncMark;
  text: string;
  /** A click refreshes unless the app is offline or already fetching. */
  disabled: boolean;
  refresh: () => Promise<void>;
}

export function useSyncMark(): SyncMarkInfo {
  const { refreshing, refresh } = useRefresh();
  const feedCount = useFeedsStore((s) => s.feeds.filter(isArticleFeed).length);
  const updatedAt = useFeedsStore((s) => s.lastRefreshedAt);
  const error = useFeedsStore((s) => s.error !== null);
  const { effectiveOffline } = useEffectiveOfflineState();
  const flushing = useSyncExternalStore(subscribeSyncFlushing, isFlushingSyncQueue, () => false);
  const waiting = useSyncExternalStore(subscribeSyncQueue, getSyncQueueLength, () => 0);
  const [hour, setHour] = useState(hourNow);
  useEffect(() => {
    const id = window.setInterval(() => setHour(hourNow()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const state = syncMarkOf({ offline: effectiveOffline, fetching: refreshing, flushing, waiting, error, hour });
  return { state, text: syncMarkText(state, { feedCount, waiting, updatedAt }), disabled: effectiveOffline || refreshing, refresh };
}
