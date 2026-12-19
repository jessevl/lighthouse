import { describe, expect, it } from 'vitest';
import { cardOf } from '@/lib/edition/test-fixtures';
import type { Entry, Feed } from '@/types/api';
import { storyOfCard, storyOfEntry } from './storyRef';
import { topicOf } from './topics';

const entry = { id: '5', feed_id: '9', title: 'A quiet title', content: '<p>Text</p>', reading_time: 3, published_at: '2026-10-30T08:00:00Z', url: 'https://x.test/a', tags: ['Jazz'], feed: { id: '9', title: 'F', category: { id: '2', title: 'Music' } } as Feed } as unknown as Entry;

describe('story refs', () => {
  it('carries the tags and the folder name from an entry to its card and on', () => {
    const card = cardOf(entry);
    expect(card.tags).toEqual(['Jazz']);
    expect(card.folderName).toBe('Music');
    expect(storyOfCard(card)).toEqual({ id: '5', title: 'A quiet title', tags: ['Jazz'], folderName: 'Music', feedId: '9' });
    expect(storyOfEntry(entry)).toEqual(storyOfCard(card));
  });

  it('leaves tags and folder name off a card whose entry has none, so stored cards stay small', () => {
    const card = cardOf({ ...entry, tags: [], feed: { id: '9', title: 'F' } as Feed });
    expect('tags' in card).toBe(false);
    expect('folderName' in card).toBe(false);
  });

  it('chooses the topic from the tags first', () => {
    expect(topicOf(storyOfCard(cardOf(entry)))).toBe('music');
  });
});
