import { describe, expect, it } from 'vitest';
import type { Feed } from '@/types/api';
import { articleFeedsOf, isArticleFeed, mediaFeedsOf, nonArticleIds } from './feed-kind';
import { totalUnread } from '@/components/shell/paneModel';

const feed = (id: string, title: string, kind?: Feed['kind']) => ({ id, title, kind }) as Feed;
const feeds = [feed('1', 'Blog'), feed('2', 'Zed show', 'show'), feed('3', 'Alpha show', 'show'), feed('4', 'Chan', 'channel'), feed('5', 'Paper', 'articles')];

describe('feed kinds', () => {
  it('reads a feed with no kind as articles', () => {
    expect(isArticleFeed(feed('1', 'x'))).toBe(true);
    expect(articleFeedsOf(feeds).map((f) => f.id)).toEqual(['1', '5']);
  });

  it('lists shows and channels by position, then by title', () => {
    expect(mediaFeedsOf(feeds, 'show').map((f) => f.id)).toEqual(['3', '2']);
    expect(mediaFeedsOf(feeds, 'show', { 2: 0, 3: 1 }).map((f) => f.id)).toEqual(['2', '3']);
    expect(mediaFeedsOf(feeds, 'channel').map((f) => f.id)).toEqual(['4']);
  });

  it('leaves shows and channels out of the Feeds unread count', () => {
    const counters = { reads: {}, unreads: { 1: 3, 2: 10, 4: 7, 5: 2 } };
    expect(totalUnread(counters, feeds)).toBe(5);
    expect(totalUnread(counters)).toBe(22);
    expect([...nonArticleIds(feeds)].sort()).toEqual(['2', '3', '4']);
  });

  it('counts only the feeds it is given when that list is already articles only (the Feeds pane)', () => {
    const counters = { reads: {}, unreads: { 1: 3, 2: 10, 4: 7, 5: 2 } };
    expect(totalUnread(counters, articleFeedsOf(feeds))).toBe(5);
  });
});
