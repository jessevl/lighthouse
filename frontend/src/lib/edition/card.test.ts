import { describe, expect, it } from 'vitest';
import { cardToEntry } from './card';
import type { StoryCard } from './types';

const card: StoryCard = {
  id: '5',
  feedId: '9',
  feedTitle: 'Feed Nine',
  folderId: '3',
  title: 'A title',
  excerpt: 'a & b',
  picture: 'https://x/i.jpg',
  strongPicture: true,
  minutes: 4,
  publishedAt: '2026-10-26T05:00:00Z',
  url: 'https://example.com/a',
  quote: null,
};

describe('cardToEntry', () => {
  it('makes an entry the reader can open', () => {
    const e = cardToEntry(card, 'read');
    expect(e).toMatchObject({ id: '5', status: 'read', title: 'A title', feed_id: '9', reading_time: 4, url: 'https://example.com/a', image_url: 'https://x/i.jpg' });
    expect(e.content).toBe('<p>a &amp; b</p>');
    expect(e.feed?.title).toBe('Feed Nine');
  });
  it('escapes markup in the excerpt', () => {
    expect(cardToEntry({ ...card, excerpt: '1 < 2 & 3' }).content).toBe('<p>1 &lt; 2 &amp; 3</p>');
  });
});
