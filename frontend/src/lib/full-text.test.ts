import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '@/types/api';

// A plain function behind the mock: vitest 5 reports a rejected promise a vi.fn returned even when the caller handles it.
let fetchImpl: (id: string) => Promise<{ content: string }> = async () => ({ content: '' });
const calls: string[] = [];
vi.mock('@/api/client', () => ({
  api: {
    fetchOriginalContent: (id: string) => {
      calls.push(id);
      return fetchImpl(id);
    },
  },
}));

const { canFetchFullText, fullTextOf, loadFullText, needsFullText, rememberFullText } = await import('./full-text');

let nextId = 1;
const story = (content: string, extra: Partial<Entry> = {}): Entry =>
  ({ id: nextId++, title: 'A story', url: 'https://example.com/a', content, feed: { source_type: 'rss', content_fetch_policy: 'rss_only' }, ...extra }) as unknown as Entry;
const PREVIEW = '<p>A short preview of the story.</p>';
const FULL = `<p>${'The whole article, paragraph after paragraph. '.repeat(60)}</p>`;

beforeEach(() => {
  calls.length = 0;
  fetchImpl = async () => ({ content: '' });
});

describe('full text for Listen', () => {
  it('speaks the article the reader fetched instead of the preview', () => {
    const e = story(PREVIEW);
    expect(fullTextOf(e)).toBe(PREVIEW);
    rememberFullText(e.id, FULL);
    expect(fullTextOf(e)).toBe(FULL);
    expect(needsFullText(e)).toBe(false);
  });

  it('keeps the feed text when it already holds more than what was fetched', () => {
    const e = story(FULL);
    rememberFullText(e.id, PREVIEW);
    expect(fullTextOf(e)).toBe(FULL);
  });

  it('fetches the article first when the feed gave only a preview', async () => {
    const e = story(PREVIEW);
    expect(needsFullText(e)).toBe(true);
    fetchImpl = async () => ({ content: FULL });
    expect(await loadFullText(e)).toBe(FULL);
    expect(calls).toEqual([e.id]);
    // Remembered: no second fetch.
    expect(needsFullText(e)).toBe(false);
  });

  it('falls back to the feed text when fetching fails', async () => {
    const e = story(PREVIEW);
    fetchImpl = async () => {
      throw new TypeError('Failed to fetch');
    };
    expect(await loadFullText(e)).toBe(PREVIEW);
  });

  it('does not fetch what cannot or need not be fetched', () => {
    expect(canFetchFullText(story(PREVIEW, { url: '' }))).toBe(false);
    expect(canFetchFullText(story(PREVIEW, { url: 'https://youtube.com/watch?v=1' }))).toBe(false);
    expect(canFetchFullText(story(PREVIEW, { feed: { source_type: 'nrc' } } as Partial<Entry>))).toBe(false);
    expect(canFetchFullText(story(PREVIEW, { feed: { source_type: 'rss', content_fetch_policy: 'always' } } as Partial<Entry>))).toBe(false);
    expect(needsFullText(story(FULL))).toBe(false);
  });
});
