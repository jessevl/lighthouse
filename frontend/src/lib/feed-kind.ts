/**
 * @file feed-kind.ts
 * @description Which feeds are stories, shows or channels. `feeds.kind` decides; a feed with no kind is a story feed. Feeds, folders, Today, Read later and the Stories search consider only article feeds; shows live in Listen and channels in Watch.
 * Pure, so stores, panes and the edition selector can share it.
 * Used by: stores/feeds, panes, FeedsView, useDragOrganize, paneModel, backend/internal/edition (the same rule in Go).
 */
import type { Feed, FeedKind } from '@/types/api';

export const kindOf = (feed: Pick<Feed, 'kind'>): FeedKind => feed.kind ?? 'articles';
export const isArticleFeed = (feed: Pick<Feed, 'kind'>): boolean => kindOf(feed) === 'articles';

export const articleFeedsOf = <T extends Pick<Feed, 'kind'>>(feeds: readonly T[]): T[] => feeds.filter(isArticleFeed);

/** Shows or channels in pane order: by their position when known, otherwise by title. */
export function mediaFeedsOf<T extends Pick<Feed, 'kind' | 'title'> & { id: string; source_type?: string }>(
  feeds: readonly T[],
  kind: Exclude<FeedKind, 'articles'>,
  positions: Readonly<Record<string, number>> = {},
): T[] {
  return feeds
    // A channel opened from search without following is a quiet source (source_type "opened"), not a followed one.
    .filter((f) => kindOf(f) === kind && f.source_type !== 'opened')
    .sort(
      (a, b) =>
        (positions[a.id] ?? Infinity) - (positions[b.id] ?? Infinity) ||
        a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }),
    );
}

/** The ids of every feed that is not a story feed (their unread counts stay out of Feeds). */
export const nonArticleIds = (feeds: readonly Pick<Feed, 'id' | 'kind'>[]): Set<string> =>
  new Set(feeds.filter((f) => !isArticleFeed(f)).map((f) => f.id));
