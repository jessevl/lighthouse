/**
 * @file comments.ts
 * @description Hacker News and Reddit discussions of a story, and the rules for finding them from a story's links. The threads are fetched through Lighthouse (`/v1/comments/hn/:id` and `/v1/comments/reddit/:subreddit/:postId`), which caches and paces the outside calls; the browser talks to no one else. A failed load is an empty thread, and the reader tries again when the story is reopened.
 * Used by: useDiscussion, the reader and the story lists (hasCommentsAvailable, hnItemOf, isHackerNewsStub), SubscribeDialog (the subreddit RSS address).
 */
import { buildApiUrl } from './base-url';
import { authedFetch } from './session';

// ==================== Hacker News ====================

export interface HNItem {
  id: number;
  type: 'story' | 'comment' | 'job' | 'poll' | 'pollopt';
  by?: string;
  time: number;
  text?: string;
  kids?: number[];
  parent?: number;
  url?: string;
  title?: string;
  score?: number;
  descendants?: number;
  deleted?: boolean;
  dead?: boolean;
}

export interface HNComment {
  id: number;
  by: string;
  time: number;
  text: string;
  kids?: number[];
  parent: number;
  children?: HNComment[];
  depth: number;
}

/**
 * Extract HN item ID from URL
 */
export function extractHNItemId(url: string): number | null {
  const match = url.match(/news\.ycombinator\.com\/item\?id=(\d+)/);
  return match ? parseInt(match[1], 10) : null;
}

/**
 * Check if URL is a Hacker News URL
 */
export function isHackerNewsUrl(url: string): boolean {
  return url.includes('news.ycombinator.com');
}

/**
 * Extract HN item ID from comments_url field
 */
export function extractHNItemIdFromCommentsUrl(commentsUrl: string): number | null {
  if (!commentsUrl) return null;
  return extractHNItemId(commentsUrl);
}

/** Fetch all comments for an HN story through Lighthouse. */
export async function fetchHNComments(storyId: number): Promise<{
  story: HNItem | null;
  comments: HNComment[];
}> {
  try {
    const res = await authedFetch(buildApiUrl(`/comments/hn/${storyId}`));
    if (!res.ok) return { story: null, comments: [] };
    const data = (await res.json()) as { story?: HNItem | null; comments?: HNComment[] };
    return { story: data.story ?? null, comments: data.comments ?? [] };
  } catch (error) {
    console.error('Failed to fetch HN comments:', error);
    return { story: null, comments: [] };
  }
}

// ==================== Reddit ====================

export interface RedditComment {
  id: string;
  author: string;
  body: string;
  body_html: string;
  created_utc: number;
  score: number;
  replies?: RedditComment[];
  depth: number;
  is_submitter: boolean;
  distinguished?: string;
  stickied?: boolean;
  permalink: string;
}

export interface RedditPost {
  id: string;
  title: string;
  author: string;
  selftext?: string;
  selftext_html?: string;
  url: string;
  permalink: string;
  score: number;
  num_comments: number;
  created_utc: number;
  subreddit: string;
  subreddit_name_prefixed: string;
}

/**
 * Extract Reddit post info from URL
 */
export function extractRedditInfo(url: string): { subreddit: string; postId: string } | null {
  const match = url.match(/reddit\.com\/r\/([^/]+)\/comments\/([^/]+)/);
  if (match) {
    return { subreddit: match[1], postId: match[2] };
  }
  return null;
}

/**
 * Check if URL is a Reddit URL
 */
export function isRedditUrl(url: string): boolean {
  return url.includes('reddit.com/r/');
}

/**
 * Fetch Reddit comments for a post through Lighthouse
 */
export async function fetchRedditComments(subreddit: string, postId: string): Promise<{
  post: RedditPost | null;
  comments: RedditComment[];
}> {
  try {
    const res = await authedFetch(buildApiUrl(`/comments/reddit/${encodeURIComponent(subreddit)}/${encodeURIComponent(postId)}`));
    if (!res.ok) return { post: null, comments: [] };
    const data = (await res.json()) as { post?: RedditPost | null; comments?: RedditComment[] };
    return { post: data.post ?? null, comments: data.comments ?? [] };
  } catch (error) {
    console.error('Failed to fetch Reddit comments:', error);
    return { post: null, comments: [] };
  }
}

// ==================== Feed addresses and story links ====================


/**
 * Get the RSS feed URL for a subreddit
 */
export function getSubredditRSSUrl(subredditName: string, sort: 'hot' | 'new' | 'top' = 'hot'): string {
  return `https://www.reddit.com/r/${subredditName}/${sort}/.rss`;
}

/** The HN item a story belongs to: from its own link when that is an HN item page, else from its comments link. */
export function hnItemOf(entry: { comments_url?: string; url?: string }): number | null {
  return (entry.url ? extractHNItemId(entry.url) : null) ?? (entry.comments_url ? extractHNItemId(entry.comments_url) : null);
}

/** Shorter than this (characters of text) and a Hacker News story's own text is only HN's link lines, not the article. */
export const HN_STUB_CHARS = 1500;

/**
 * A Hacker News story that does not carry its article: its link is the HN page, or the feed gave only HN's
 * "Article URL / Comments URL / Points" lines. The reader fetches the article for it on open, whatever the feed's fetch setting.
 */
export function isHackerNewsStub(entry: { comments_url?: string; url?: string }, text: string): boolean {
  if (entry.url && extractHNItemId(entry.url)) return true;
  return hnItemOf(entry) !== null && text.trim().length < HN_STUB_CHARS;
}

/**
 * Check if an entry has comments available from HN or Reddit
 */
export function hasCommentsAvailable(entry: { comments_url?: string; url?: string }): boolean {
  if (entry.url && isHackerNewsUrl(entry.url) && extractHNItemId(entry.url)) return true;
  if (entry.comments_url) {
    if (isHackerNewsUrl(entry.comments_url)) {
      return !!extractHNItemIdFromCommentsUrl(entry.comments_url);
    }
    if (isRedditUrl(entry.comments_url)) {
      return !!extractRedditInfo(entry.comments_url);
    }
  }
  if (entry.url && isRedditUrl(entry.url)) {
    return !!extractRedditInfo(entry.url);
  }
  return false;
}
