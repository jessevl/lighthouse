/**
 * @file pinned-feeds.ts
 * @description The feeds pinned to the rail pane (KEYS.pinnedFeeds). A change fires PINNED_FEEDS_CHANGED on window so the pane and the feed menu stay in step.
 * Used by: shell/panes.tsx (usePinnedFeeds), FeedContextMenu.
 */
import { KEYS } from './storage-keys';

export const PINNED_FEEDS_CHANGED = 'lighthouse:pinned-feeds';

export function readPinnedFeeds(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEYS.pinnedFeeds) || '[]');
    return Array.isArray(parsed) ? parsed.filter((n): n is string => typeof n === 'string') : [];
  } catch {
    return [];
  }
}

export function isFeedPinned(feedId: string): boolean {
  return readPinnedFeeds().includes(feedId);
}

/** Pin the feed if it is not pinned, unpin it if it is. Returns whether it is pinned now. */
export function togglePinnedFeed(feedId: string): boolean {
  const current = readPinnedFeeds();
  const pinned = !current.includes(feedId);
  const next = pinned ? [...current, feedId] : current.filter((id) => id !== feedId);
  try {
    localStorage.setItem(KEYS.pinnedFeeds, JSON.stringify(next));
  } catch {
    // storage unavailable: the pin lasts for this session only (the pane keeps its own state)
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PINNED_FEEDS_CHANGED, { detail: next }));
  return pinned;
}
