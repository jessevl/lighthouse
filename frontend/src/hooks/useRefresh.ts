/**
 * @file useRefresh.ts
 * @description The refresh state and action of the feeds store as one hook: `refreshing` drives the rail mark and the sync pill, `refresh` re-fetches entries, counters and feeds.
 * Used by: routes/_app.tsx, the desktop shell.
 */
import { useFeedsStore } from '@/stores/feeds';

export function useRefresh() {
  const refreshing = useFeedsStore((s) => s.refreshing);
  const refresh = useFeedsStore((s) => s.refresh);
  return { refreshing, refresh };
}
