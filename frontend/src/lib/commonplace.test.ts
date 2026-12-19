import { describe, expect, it } from 'vitest';
import type { BookHighlight, StoryHighlight } from '@/types/api';
import { NO_FILTER, commonplaceMarkdown, countLine, filterItems, fromBookHighlight, fromStoryHighlight, groupItems, isFiltered } from './commonplace';

const book = { id: 'b1', title: 'Moby-Dick', author: 'Herman Melville' };
const bh = (id: string, text: string, extra: Partial<BookHighlight> = {}): BookHighlight => ({
  id, book_id: 'b1', cfi_range: `cfi-${id}`, text, note: '', color: 'yellow', chapter: 'Loomings', created_at: '2026-01-01T10:00:00Z', ...extra,
});
const sh = (id: string, text: string, extra: Partial<StoryHighlight> = {}): StoryHighlight => ({
  id, entry_id: 'e1', paragraph: 0, start: 0, end: text.length, text, note: '', color: 'green', created_at: '2026-01-03T10:00:00Z',
  entry_title: 'Lamps', entry_url: 'https://x.test/lamps', entry_author: 'Ann', feed_id: 'f1', feed_title: 'The Lamp Post', ...extra,
});

const items = [
  fromBookHighlight(book, bh('1', 'Call me Ishmael.')),
  fromBookHighlight(book, bh('2', 'Whiteness of the whale', { color: 'blue', note: 'Important', created_at: '2026-01-02T10:00:00Z' })),
  fromStoryHighlight(sh('3', 'The lamp turns slowly')),
  fromStoryHighlight(sh('4', 'Café light', { feed_id: 'f2', feed_title: 'Aardvark Daily', created_at: '2026-01-04T10:00:00Z' })),
];

describe('filterItems', () => {
  it('splits books and stories', () => {
    expect(filterItems(items, { ...NO_FILTER, kind: 'books' }).map((i) => i.id)).toEqual(['1', '2']);
    expect(filterItems(items, { ...NO_FILTER, kind: 'articles' }).map((i) => i.id)).toEqual(['3', '4']);
  });
  it('filters by colour', () => {
    expect(filterItems(items, { ...NO_FILTER, hue: 'blue' }).map((i) => i.id)).toEqual(['2']);
  });
  it('searches quote, note, source and story title, every word, ignoring case and accents', () => {
    const find = (query: string) => filterItems(items, { ...NO_FILTER, query }).map((i) => i.id);
    expect(find('ISHMAEL')).toEqual(['1']);
    expect(find('important')).toEqual(['2']);
    expect(find('lamp post')).toEqual(['3']);
    expect(find('lamps turns')).toEqual(['3']);
    expect(find('cafe')).toEqual(['4']);
    expect(find('nothing here')).toEqual([]);
  });
  it('says when a filter is on', () => {
    expect(isFiltered(NO_FILTER)).toBe(false);
    expect(isFiltered({ ...NO_FILTER, query: ' ' })).toBe(false);
    expect(isFiltered({ ...NO_FILTER, hue: 'pink' })).toBe(true);
  });
});

describe('groupItems', () => {
  it('groups by book and by feed, newest first', () => {
    const groups = groupItems(items, 'newest');
    expect(groups.map((g) => g.title)).toEqual(['Aardvark Daily', 'The Lamp Post', 'Moby-Dick']);
    expect(groups[2].items.map((i) => i.id)).toEqual(['2', '1']);
  });
  it('orders by source A to Z', () => {
    expect(groupItems(items, 'source').map((g) => g.title)).toEqual(['Aardvark Daily', 'Moby-Dick', 'The Lamp Post']);
  });
  it('keeps a book and a feed with the same id apart', () => {
    const a = fromBookHighlight({ ...book, id: 'same' }, bh('9', 'x'));
    const b = fromStoryHighlight(sh('8', 'y', { feed_id: 'same' }));
    expect(groupItems([a, b], 'newest')).toHaveLength(2);
  });
});

describe('export and the count', () => {
  it('writes books and feeds, with the story link under each quote', () => {
    const md = commonplaceMarkdown(groupItems(filterItems(items, { ...NO_FILTER, kind: 'articles' }), 'source'));
    expect(md).toContain('## Aardvark Daily');
    expect(md).toContain('From: [Lamps](https://x.test/lamps) by Ann');
    expect(md).not.toContain('Moby-Dick');
  });
  it('is empty with nothing to export', () => {
    expect(commonplaceMarkdown([])).toBe('');
  });
  it('counts', () => {
    expect(countLine(items, groupItems(items, 'newest'))).toBe('4 highlights in 1 book and 2 feeds');
    expect(countLine([], [])).toBe('0 highlights');
  });
});
