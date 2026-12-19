/**
 * @file syncMark.ts
 * @description What the sync dot shows and says: one state from the app's facts, and the words for it. Pure, so the order of the rules can be tested. Offline wins over everything, then fetching, a failed fetch, read marks waiting to go up, and at last the hour (night is a state of its own, drawn as plain synced).
 *
 * Used by: useSyncMark, SyncStatus.
 */

/** Night, as the clay kit's `phaseOf` has it (21:00 to 05:00). Not imported from there: that would put the whole clay kit in the entry chunk. */
const isNight = (hour: number): boolean => hour >= 21 || hour < 5;

export type SyncMark = 'idle' | 'fetch' | 'waiting' | 'offline' | 'error' | 'night';

export interface SyncFacts {
  offline: boolean;
  /** Feeds are being fetched. */
  fetching: boolean;
  /** The offline queue is being sent. */
  flushing: boolean;
  /** Read marks waiting to go up. */
  waiting: number;
  /** The last fetch failed. */
  error: boolean;
  /** The local hour, 0 to 24. */
  hour: number;
}

export function syncMarkOf({ offline, fetching, flushing, waiting, error, hour }: SyncFacts): SyncMark {
  if (offline) return 'offline';
  if (fetching || flushing) return 'fetch';
  if (error) return 'error';
  if (waiting > 0) return 'waiting';
  return isNight(hour) ? 'night' : 'idle';
}

const clock = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** The words for a state: the tooltip, the label and the live region say the same thing. */
export function syncMarkText(state: SyncMark, o: { feedCount: number; waiting: number; updatedAt: number | null }): string {
  switch (state) {
    case 'fetch':
      return o.feedCount > 0 ? `Fetching ${o.feedCount} ${o.feedCount === 1 ? 'feed' : 'feeds'}` : 'Fetching';
    case 'waiting':
      return `${o.waiting} read ${o.waiting === 1 ? 'mark' : 'marks'} waiting to go up`;
    case 'offline':
      return 'Offline';
    case 'error':
      return 'Could not fetch feeds';
    default:
      return o.updatedAt ? `Up to date · updated ${clock(o.updatedAt)}` : 'Up to date';
  }
}
