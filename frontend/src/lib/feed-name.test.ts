/**
 * @file feed-name.test.ts
 * @description A feed's address is never shown as its name: the placeholder per kind, and the walk over an API answer.
 */
import { describe, expect, it } from 'vitest';
import { feedName, isUnresolvedTitle, nameUnresolvedFeeds, placeholderFeedName } from './feed-name';

const YT = 'https://www.youtube.com/feeds/videos.xml?channel_id=UCtest';

describe('isUnresolvedTitle', () => {
  it('is true for an address or nothing, false for a name', () => {
    expect(isUnresolvedTitle(YT)).toBe(true);
    expect(isUnresolvedTitle('  ')).toBe(true);
    expect(isUnresolvedTitle(undefined)).toBe(true);
    expect(isUnresolvedTitle('Paper Planets')).toBe(false);
  });
});

describe('placeholderFeedName', () => {
  it('names a YouTube channel, a playlist, a show and a plain feed', () => {
    expect(placeholderFeedName({ feed_url: YT })).toBe('YouTube channel');
    expect(placeholderFeedName({ feed_url: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PL1' })).toBe('YouTube playlist');
    expect(placeholderFeedName({ feed_url: 'https://pod.example/feed.xml', kind: 'show' })).toBe('Podcast');
    expect(placeholderFeedName({ feed_url: 'https://www.news.example/rss' })).toBe('news.example');
    expect(placeholderFeedName({ feed_url: 'not a url' })).toBe('Feed');
  });
});

describe('feedName', () => {
  it('keeps a real title and replaces an address', () => {
    expect(feedName({ feed_url: YT, title: 'Paper Planets' })).toBe('Paper Planets');
    expect(feedName({ feed_url: YT, title: YT })).toBe('YouTube channel');
  });
});

describe('nameUnresolvedFeeds', () => {
  it('names feeds in a list and the feed inside each entry, and leaves real names alone', () => {
    const data = {
      feeds: [{ feed_url: YT, title: YT }, { feed_url: 'https://a.example/f', title: 'Alpha' }],
      entries: [{ id: 'e1', title: 'A video', feed: { feed_url: YT, title: YT, kind: 'channel' } }],
    };
    nameUnresolvedFeeds(data);
    expect(data.feeds.map((f) => f.title)).toEqual(['YouTube channel', 'Alpha']);
    expect(data.entries[0].feed.title).toBe('YouTube channel');
    expect(data.entries[0].title).toBe('A video');
  });
  it('does not touch an entry whose own title is an address', () => {
    const data = [{ id: 'e1', url: 'https://x.example/a', title: 'https://x.example/a' }];
    nameUnresolvedFeeds(data);
    expect(data[0].title).toBe('https://x.example/a');
  });
});
