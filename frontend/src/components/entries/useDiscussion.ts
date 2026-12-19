/**
 * @file useDiscussion.ts
 * @description Loads the Hacker News or Reddit thread of a story once and shares it: the story header's comment chip, the reading panel's top comment and the full thread all read the same fetch.
 * Used by: ArticleReader, ReadingPanel, CommentsPanel.
 */
import { useEffect, useState } from 'react';
import {
  extractHNItemId,
  extractHNItemIdFromCommentsUrl,
  extractRedditInfo,
  fetchHNComments,
  fetchRedditComments,
  isHackerNewsUrl,
  isRedditUrl,
  type HNComment,
  type RedditComment,
} from '@/api/comments';
import type { Entry } from '@/types/api';

export type DiscussionSource = 'hn' | 'reddit';

type SourceRef = { type: 'hn'; key: string; itemId: number } | { type: 'reddit'; key: string; subreddit: string; postId: string };

export interface Discussion {
  source: DiscussionSource;
  hn: HNComment[];
  reddit: RedditComment[];
  count: number;
  storyTitle: string;
}

export const SOURCE_LABEL: Record<DiscussionSource, string> = { hn: 'Hacker News', reddit: 'Reddit' };

/** Where a story's discussion lives, from its comments link or its own address. */
export function getDiscussionRef(entry: Pick<Entry, 'comments_url' | 'url'>): SourceRef | null {
  // A story whose own link is an HN item page (the server finds the article behind it when it is read).
  const ownItem = entry.url && isHackerNewsUrl(entry.url) ? extractHNItemId(entry.url) : null;
  if (ownItem) return { type: 'hn', key: `hn:${ownItem}`, itemId: ownItem };
  if (entry.comments_url) {
    if (isHackerNewsUrl(entry.comments_url)) {
      const itemId = extractHNItemIdFromCommentsUrl(entry.comments_url);
      if (itemId) return { type: 'hn', key: `hn:${itemId}`, itemId };
    }
    if (isRedditUrl(entry.comments_url)) {
      const info = extractRedditInfo(entry.comments_url);
      if (info) return { type: 'reddit', key: `reddit:${info.postId}`, ...info };
    }
  }
  if (entry.url && isRedditUrl(entry.url)) {
    const info = extractRedditInfo(entry.url);
    if (info) return { type: 'reddit', key: `reddit:${info.postId}`, ...info };
  }
  return null;
}

/** The thread's own page (Hacker News or Reddit), for "Open on …"; null when the story has none. */
export function discussionUrl(entry: Pick<Entry, 'comments_url' | 'url'>): string | null {
  const ref = getDiscussionRef(entry);
  if (!ref) return null;
  return ref.type === 'hn'
    ? `https://news.ycombinator.com/item?id=${ref.itemId}`
    : `https://www.reddit.com/r/${ref.subreddit}/comments/${ref.postId}/`;
}

const cache = new Map<string, Promise<Discussion>>();

function load(ref: SourceRef): Promise<Discussion> {
  const cached = cache.get(ref.key);
  if (cached) return cached;
  const promise: Promise<Discussion> =
    ref.type === 'hn'
      ? fetchHNComments(ref.itemId).then(({ story, comments }) => ({
          source: 'hn' as const,
          hn: comments,
          reddit: [],
          count: story?.descendants || comments.length,
          storyTitle: story?.title || '',
        }))
      : fetchRedditComments(ref.subreddit, ref.postId).then(({ post, comments }) => ({
          source: 'reddit' as const,
          hn: [],
          reddit: comments,
          count: post?.num_comments || comments.length,
          storyTitle: post?.title || '',
        }));
  cache.set(ref.key, promise);
  // A failed or empty load is not kept (the API helpers answer a failure with an empty thread), so reopening the story tries again.
  promise.then((data) => { if (data.count === 0) cache.delete(ref.key); }, () => cache.delete(ref.key));
  return promise;
}

export interface DiscussionState {
  /** The story has a discussion thread somewhere (it may not have loaded yet). */
  available: boolean;
  loading: boolean;
  error: string | null;
  data: Discussion | null;
}

/** `enabled` false skips the fetch (the thread is only needed once something shows it). */
export function useDiscussion(entry: Pick<Entry, 'comments_url' | 'url'>, enabled = true): DiscussionState {
  const ref = getDiscussionRef(entry);
  const key = ref?.key ?? null;
  const [state, setState] = useState<{ key: string | null; loading: boolean; error: string | null; data: Discussion | null }>({
    key: null,
    loading: false,
    error: null,
    data: null,
  });

  useEffect(() => {
    if (!ref || !enabled) return;
    let cancelled = false;
    load(ref)
      .then((data) => { if (!cancelled) setState({ key: ref.key, loading: false, error: null, data }); })
      .catch((error) => {
        console.error(error);
        if (!cancelled) setState({ key: ref.key, loading: false, error: 'Failed to load comments', data: null });
      });
    return () => { cancelled = true; };
    // `ref` is derived from `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  const current = state.key === key;
  return {
    available: ref !== null,
    loading: ref !== null && enabled && (!current || state.loading),
    error: current ? state.error : null,
    data: current ? state.data : null,
  };
}
