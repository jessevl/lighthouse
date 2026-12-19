/**
 * @file feed-front.ts
 * @description The words and rules behind a feed's front page, as pure functions: the cadence ("about 6 a week"), the finish rate from this device's story progress, the status line, and when to offer to pause a feed you have skipped. Plus the "Keep it" memory.
 * Used by: components/feeds/FeedFront.
 */
import { KEYS } from '@/lib/storage-keys';
import { STARTED_AT, isFinished, type StoryProgress } from '@/lib/story-progress';
import type { FeedStats } from '@/types/api';

/** "about 6 a week", "about 2 a month", "rarely". */
export function cadenceText(perWeek: number): string {
  if (!(perWeek > 0)) return 'rarely';
  if (perWeek >= 0.5) return `about ${Math.max(1, Math.round(perWeek))} a week`;
  const perMonth = Math.round(perWeek * 4.35);
  return perMonth >= 1 ? `about ${perMonth} a month` : 'rarely';
}

/** Local opens only: a stub record (updatedAt 0) or one that only came from another device does not count. */
export function opensOf(feedId: string, records: StoryProgress[]): StoryProgress[] {
  return records.filter((r) => r.feedId === feedId && r.updatedAt > 0 && r.fraction >= STARTED_AT);
}

export interface FinishRate {
  opened: number;
  finished: number;
  /** finished / opened, 0..1; null when nothing was opened. */
  rate: number | null;
}

export function finishRate(feedId: string, records: StoryProgress[]): FinishRate {
  const opens = opensOf(feedId, records);
  const finished = opens.filter(isFinished).length;
  return { opened: opens.length, finished, rate: opens.length ? finished / opens.length : null };
}

/** "You finish about 7 in 10 you open", or a plain count when there are too few opens to call it a rate. */
export function finishText(f: FinishRate): string {
  if (f.rate === null) return "You haven't opened one yet";
  if (f.opened < 5) return `You've finished ${f.finished} of the ${f.opened} you opened`;
  return `You finish about ${Math.round(f.rate * 10)} in 10 you open`;
}

export function unreadText(unread: number): string {
  return `${unread} unread`;
}

/** The whole line: "About 6 a week · 43 unread · You finish about 7 in 10 you open". */
export function frontLine(stats: Pick<FeedStats, 'per_week' | 'unread'>, rate: FinishRate): string {
  const cadence = cadenceText(stats.per_week);
  return [cadence.charAt(0).toUpperCase() + cadence.slice(1), unreadText(stats.unread), finishText(rate)].join(' · ');
}

export const PRUNE_AFTER = 40;

/** The newest 40 are all read, and none of them was opened on this device. */
export function shouldOfferPause(stats: Pick<FeedStats, 'newest_40'>, records: StoryProgress[]): boolean {
  const newest = stats.newest_40;
  if (newest.length < PRUNE_AFTER) return false;
  if (!newest.every((e) => e.status === 'read')) return false;
  const opened = new Set(records.filter((r) => r.updatedAt > 0).map((r) => r.id));
  return !newest.some((e) => opened.has(e.id));
}

export function keptFeeds(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEYS.feedFrontKept) || '[]');
    return Array.isArray(raw) ? raw.filter((n): n is string => typeof n === 'string') : [];
  } catch {
    return [];
  }
}

export function keepFeed(feedId: string): void {
  const kept = keptFeeds();
  if (kept.includes(feedId)) return;
  try {
    localStorage.setItem(KEYS.feedFrontKept, JSON.stringify([...kept, feedId]));
  } catch {
    // storage full or blocked: the card comes back next time
  }
}
