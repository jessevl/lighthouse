/**
 * @file feed-name.ts
 * @description A feed whose name never resolved has its own address for a title (a channel followed while YouTube could
 * not be reached, an OPML import of YouTube feeds). The server names it on the next fetch; until then the app never
 * shows an address as a name: a channel is "YouTube channel", a playlist "YouTube playlist", a show "Podcast", any
 * other feed its site. `nameUnresolvedFeeds` applies this to every feed an API answer carries (feed lists and the
 * `feed` of each entry), so no screen has to know.
 * Used by: api/client (request).
 */

const URLISH = /^https?:\/\//i;

interface FeedLike {
  feed_url: string;
  title: string;
  kind?: string;
}

/** True when a title is an address (or empty), so it cannot serve as a name. */
export function isUnresolvedTitle(title: string | null | undefined): boolean {
  const t = (title ?? '').trim();
  return t === '' || URLISH.test(t);
}

const hostOf = (raw: string): string => {
  try {
    return new URL(raw).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/** The plain name shown in place of an address, from what the feed is. */
export function placeholderFeedName(feed: Pick<FeedLike, 'feed_url' | 'kind'>): string {
  const host = hostOf(feed.feed_url);
  if (host.endsWith('youtube.com') || host === 'youtu.be') {
    return /[?&]playlist_id=/.test(feed.feed_url) ? 'YouTube playlist' : 'YouTube channel';
  }
  if (feed.kind === 'channel') return 'YouTube channel';
  if (feed.kind === 'show') return 'Podcast';
  return host || 'Feed';
}

/** The name to show for a feed: its title, or the placeholder while the title is an address. */
export function feedName(feed: FeedLike): string {
  return isUnresolvedTitle(feed.title) ? placeholderFeedName(feed) : feed.title;
}

const isFeedLike = (v: unknown): v is FeedLike => {
  const o = v as Partial<FeedLike> | null;
  return !!o && typeof o === 'object' && typeof o.feed_url === 'string' && typeof o.title === 'string';
};

/** Walks an API answer (lists and nested objects, a few levels deep) and names every feed whose title is an address. */
export function nameUnresolvedFeeds<T>(data: T, depth = 0): T {
  if (depth > 4 || data === null || typeof data !== 'object') return data;
  if (Array.isArray(data)) {
    for (const item of data) nameUnresolvedFeeds(item, depth + 1);
    return data;
  }
  if (isFeedLike(data) && isUnresolvedTitle(data.title)) data.title = placeholderFeedName(data);
  for (const key of Object.keys(data)) {
    const v = (data as Record<string, unknown>)[key];
    if (v !== null && typeof v === 'object') nameUnresolvedFeeds(v, depth + 1);
  }
  return data;
}
