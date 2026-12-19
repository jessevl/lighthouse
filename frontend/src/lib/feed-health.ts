/**
 * @file feed-health.ts
 * @description How a followed feed is doing, as pure functions: the health chip (Fine, Slow, Quiet, Failing, or Paused when updates are off), the "Problems" count, the sort that puts problems first, and the relative times the table shows.
 * Rules: Paused = updates turned off. Failing = the last fetches errored. Quiet = no story for 30 days or more (or ever). Slow = the last story is 7 to 29 days old. Anything else is Fine. A feed from a server that does not report its last story counts as Fine.
 * Used by: FeedsView, FeedPanel, FeedsBar.
 */
import type { Feed } from '@/types/api';

export type FeedHealthState = 'fine' | 'slow' | 'quiet' | 'failing' | 'paused';

export interface FeedHealth {
  state: FeedHealthState;
  /** The chip's word. */
  label: string;
  /** Whole days the feed has been failing, when the server says since when. */
  failingDays: number | null;
  /** Whole days since the last story; null when there never was one (or the server did not say). */
  quietDays: number | null;
}

const DAY = 86_400_000;
const SLOW_AFTER_DAYS = 7;
const QUIET_AFTER_DAYS = 30;

export const HEALTH_LABEL: Record<FeedHealthState, string> = {
  fine: 'Fine',
  slow: 'Slow',
  quiet: 'Quiet',
  failing: 'Failing',
  paused: 'Paused',
};

/** The API writes SQLite datetimes as "2026-03-14 09:00:00" in UTC, without a zone; ISO strings pass through. */
export function parseServerDate(value: string | null | undefined): number | null {
  if (!value) return null;
  const hasZone = /[zZ]|[+-]\d\d:?\d\d$/.test(value);
  const iso = value.includes('T') ? value : value.replace(' ', 'T');
  const t = Date.parse(hasZone ? iso : `${iso}Z`);
  return Number.isFinite(t) ? t : null;
}

export function classifyFeedHealth(feed: Feed, now: number | Date = Date.now()): FeedHealth {
  const at = typeof now === 'number' ? now : now.getTime();
  const failingSince = parseServerDate(feed.failing_since);
  const failingDays = failingSince !== null ? Math.max(0, Math.floor((at - failingSince) / DAY)) : null;
  const lastStory = parseServerDate(feed.last_entry_at);
  const reportsLastStory = feed.last_entry_at !== undefined;
  const quietDays = lastStory !== null ? Math.max(0, Math.floor((at - lastStory) / DAY)) : null;

  const result = (state: FeedHealthState): FeedHealth => ({ state, label: HEALTH_LABEL[state], failingDays, quietDays });

  if (feed.disabled) return result('paused');
  if (feed.parsing_error_count > 0) return result('failing');
  if (reportsLastStory) {
    if (quietDays === null || quietDays >= QUIET_AFTER_DAYS) return result('quiet');
    if (quietDays >= SLOW_AFTER_DAYS) return result('slow');
  }
  return result('fine');
}

/** What the "Problems" filter and its count cover: Failing and Quiet. */
export function isProblem(health: FeedHealth): boolean {
  return health.state === 'failing' || health.state === 'quiet';
}

export function countProblems(feeds: readonly Feed[], now: number | Date = Date.now()): number {
  return feeds.filter((feed) => isProblem(classifyFeedHealth(feed, now))).length;
}

const SORT_RANK: Record<FeedHealthState, number> = { failing: 0, quiet: 1, slow: 2, fine: 2, paused: 2 };

/** Problems first (Failing, then Quiet), everything else by name. */
export function sortProblemsFirst(feeds: readonly Feed[], now: number | Date = Date.now()): Feed[] {
  return [...feeds]
    .map((feed) => ({ feed, rank: SORT_RANK[classifyFeedHealth(feed, now).state] }))
    .sort((a, b) => a.rank - b.rank || a.feed.title.localeCompare(b.feed.title))
    .map((row) => row.feed);
}

/** "7 min ago", "2h ago", "19 days ago", "4 months ago"; the table's Last story column. */
export function formatAgo(value: string | null | undefined, now: number | Date = Date.now()): string {
  const t = parseServerDate(value);
  if (t === null) return 'No stories yet';
  const at = typeof now === 'number' ? now : now.getTime();
  const mins = Math.floor((at - t) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 60) return `${days} days ago`;
  const months = Math.floor(days / 30);
  if (months < 24) return `${months} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

/** "next in 54 min" / "overdue": the footer of the feed panel. */
export function formatNextIn(value: string | null | undefined, now: number | Date = Date.now()): string {
  const t = parseServerDate(value);
  if (t === null) return '';
  const at = typeof now === 'number' ? now : now.getTime();
  const mins = Math.round((t - at) / 60_000);
  if (mins <= 0) return 'next check is due';
  if (mins < 60) return `next in ${mins} min`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `next in ${hours}h`;
  return `next in ${Math.round(hours / 24)} days`;
}

/** "about 5 a week" for discovery cards; null when the feed gave too few dated stories to say. */
export function formatPerWeek(perWeek: number | undefined): string | null {
  if (!perWeek || perWeek <= 0) return null;
  if (perWeek < 1) return perWeek >= 0.5 ? 'about one every two weeks' : 'less than one a week';
  const n = Math.round(perWeek);
  return n >= 14 ? `about ${Math.round(n / 7)} a day` : `about ${n} a week`;
}

/** What a fetch error means, in words: "The server answers 404 at /feed.". */
export function describeFeedError(message: string, feedUrl = ''): { text: string; moved: boolean } {
  const m = (message || '').trim();
  let path = '';
  try {
    const pathname = new URL(feedUrl).pathname;
    if (pathname && pathname !== '/') path = pathname;
  } catch {
    // not an absolute address: say nothing of the path
  }
  const http = /HTTP\s*(\d{3})/i.exec(m);
  if (http) {
    const code = http[1];
    return { text: `The server answers ${code}${path ? ` at ${path}` : ''}.`, moved: code === '404' || code === '410' || code === '301' || code === '308' };
  }
  if (/timed out|timeout/i.test(m)) return { text: 'The server took too long to answer.', moved: false };
  if (/ENOTFOUND|getaddrinfo|could not resolve/i.test(m)) return { text: 'The address could not be found.', moved: true };
  if (/certificate|ssl|tls/i.test(m)) return { text: "The site's security certificate was refused.", moved: false };
  if (!m) return { text: 'The last check failed.', moved: false };
  return { text: `The last check failed: ${m.replace(/[.\s]+$/, '')}.`, moved: false };
}

/** The words behind the "!" mark: one feed, or how many of a folder's feeds, could not be fetched. */
export function failingText(failing: boolean | number): string {
  if (typeof failing !== 'number' || failing <= 1) return 'Could not be fetched';
  return `${failing} feeds could not be fetched`;
}
