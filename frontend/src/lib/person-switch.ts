/**
 * @file person-switch.ts
 * @description One device, several people: when someone other than the last person signs in, what the last person left on this device (their lists, queue, offline copies, progress, pending changes) is cleared before the new person sees anything, so nothing of one person's library shows up in, or is sent as, another's. The same person signing in again keeps everything. Device-wide choices (theme, connection, device id) stay.
 * Used by: stores/auth (sign-in and the claim link).
 */
import { CACHES, KEYS } from '@/lib/storage-keys';

/** The keys that hold one person's things. Everything else under KEYS is the device's. */
export const PERSONAL_KEYS: readonly string[] = [
  KEYS.feeds, KEYS.books, KEYS.mediaQueue, KEYS.nowTab, KEYS.readToday, KEYS.storyProgress, KEYS.readingWeek, KEYS.today,
  KEYS.readLaterMerged, KEYS.whatsNewSeen, KEYS.feedFrontKept, KEYS.pinnedFeeds,
  KEYS.iconCache, KEYS.podcastArtwork, KEYS.lastArtwork, KEYS.syncQueue, KEYS.offlineItems, KEYS.epubLocationsRegistry, KEYS.player, KEYS.ai, KEYS.aiSeen, KEYS.aiDigest, KEYS.speechCopies,
];

export interface PersonSwitchDeps {
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  deleteCache: (name: string) => Promise<unknown>;
}

/**
 * Record who is signed in. Returns true when this is a different person than the last, after clearing what was left.
 * The caller reloads the page then, since the stores in memory still hold the last person's lists.
 */
export async function adoptPerson(userId: string, deps: PersonSwitchDeps = { storage: localStorage, deleteCache: (n) => caches.delete(n) }): Promise<boolean> {
  let last: string | null = null;
  try {
    last = deps.storage.getItem(KEYS.lastPerson);
  } catch {
    /* no storage */
  }
  try {
    deps.storage.setItem(KEYS.lastPerson, userId);
  } catch {
    /* private mode */
  }
  if (!last || last === userId) return false;
  for (const key of PERSONAL_KEYS) {
    try {
      deps.storage.removeItem(key);
    } catch {
      /* nothing stored */
    }
  }
  await Promise.all([CACHES.offline, CACHES.epubLocations].map((n) => deps.deleteCache(n).catch(() => undefined)));
  return true;
}
