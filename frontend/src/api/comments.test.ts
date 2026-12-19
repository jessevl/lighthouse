import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchHNComments, fetchRedditComments, hasCommentsAvailable, hnItemOf, isHackerNewsStub } from './comments';
import { clearToken, setToken } from './session';
import { discussionUrl, getDiscussionRef } from '@/components/entries/useDiscussion';

const callAt = <A extends unknown[]>(mock: { mock: { calls: A[] } }, index: number): A => {
  const call = mock.mock.calls[index];
  if (!call) throw new Error(`fetch call #${index} was never made`);
  return call;
};

const HN = 'https://news.ycombinator.com/item?id=4242';

describe('Hacker News stories', () => {
  it('a story whose own link is an HN item has that thread as its discussion', () => {
    const entry = { url: HN, comments_url: '' };
    expect(hnItemOf(entry)).toBe(4242);
    expect(hasCommentsAvailable(entry)).toBe(true);
    expect(getDiscussionRef(entry)).toEqual({ type: 'hn', key: 'hn:4242', itemId: 4242 });
    expect(discussionUrl(entry)).toBe(HN);
  });

  it('keeps the same thread once the server moved the story to its article', () => {
    expect(getDiscussionRef({ url: 'https://example.com/post', comments_url: HN })?.key).toBe('hn:4242');
  });

  it('is a stub when it links to HN, or carries only HN link lines', () => {
    expect(isHackerNewsStub({ url: HN, comments_url: '' }, 'A long text '.repeat(400))).toBe(true);
    expect(isHackerNewsStub({ url: 'https://example.com/a', comments_url: HN }, 'Article URL: https://example.com/a Comments URL: … Points: 120')).toBe(true);
  });

  it('is not a stub when the feed gave the article, or the story is not from HN', () => {
    expect(isHackerNewsStub({ url: 'https://example.com/a', comments_url: HN }, 'Word '.repeat(600))).toBe(false);
    expect(isHackerNewsStub({ url: 'https://example.com/a', comments_url: '' }, '')).toBe(false);
  });

  it('a Reddit thread links to its own page', () => {
    expect(discussionUrl({ url: 'https://www.reddit.com/r/rust/comments/abc123/title/', comments_url: '' })).toBe('https://www.reddit.com/r/rust/comments/abc123/');
    expect(discussionUrl({ url: 'https://example.com', comments_url: '' })).toBeNull();
  });
});

describe('threads come through Lighthouse', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    setToken('tok');
  });
  afterEach(() => {
    fetchMock.mockReset();
    clearToken();
    vi.unstubAllGlobals();
  });

  it('asks /v1/comments/hn/:id with the token, never hn.algolia.com', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ story: { id: 4242, type: 'story', time: 1, descendants: 2 }, comments: [{ id: 1, by: 'a', time: 1, text: 'x', parent: 4242, depth: 0 }] })));
    const out = await fetchHNComments(4242);
    expect(String(callAt(fetchMock, 0)[0])).toBe('/v1/comments/hn/4242');
    expect(new Headers((callAt(fetchMock, 0)[1] as RequestInit).headers).get('Authorization')).toBe('Bearer tok');
    expect(out.story?.descendants).toBe(2);
    expect(out.comments).toHaveLength(1);
  });

  it('asks /v1/comments/reddit/:subreddit/:postId', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ post: { id: 'abc', title: 'T', num_comments: 1 }, comments: [] })));
    const out = await fetchRedditComments('rust', 'abc123');
    expect(String(callAt(fetchMock, 0)[0])).toBe('/v1/comments/reddit/rust/abc123');
    expect(out.post?.title).toBe('T');
  });

  it('reads a failed load as an empty thread', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error_message: 'Hacker News is not reachable right now' }), { status: 502 }));
    expect(await fetchHNComments(4242)).toEqual({ story: null, comments: [] });
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await fetchRedditComments('rust', 'abc123')).toEqual({ post: null, comments: [] });
  });
});
