import { describe, expect, it } from 'vitest';
import type { Book, BookHighlight, BookProgress } from '@/types/api';
import { readingBookTile, onAirTile, onScreenTile, pickHighlight, quoteBooks, quotableHighlights, ringFrom, shelfTiles, wantsShelfQuote } from './shelf';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 9, 27, 9, 0, 0);
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();
const book = (id: string, title = `Book ${id}`) => ({ id, title }) as Book;
const prog = (percentage: number, days: number): BookProgress => ({ cfi: 'x', percentage, chapter: '', updated_at: ago(days) });
const hl = (id: string, len: number): BookHighlight => ({ id, book_id: '1', cfi_range: '', text: 'a'.repeat(len), note: '', color: '', chapter: '', created_at: '' });
describe('A4: which books and highlights', () => {
  it('takes books read in the last 30 days between 2 % and 99.5 %', () => {
    const books = [book('1'), book('2'), book('3'), book('4'), book('5')];
    const progress = { 1: prog(0.5, 3), 2: prog(0.01, 3), 3: prog(0.996, 3), 4: prog(0.5, 31), 5: prog(0.02, 29) };
    expect(quoteBooks(books, progress, {}, NOW).map((b) => b.id)).toEqual(['1', '5']);
  });
  it('counts the local opening as reading too', () => {
    expect(quoteBooks([book('1')], { 1: prog(0.5, 90) }, { 1: ago(2) }, NOW)).toHaveLength(1);
  });
  it('keeps highlights of 40 to 280 characters', () => {
    expect(quotableHighlights([hl('1', 39), hl('2', 40), hl('3', 280), hl('4', 281)]).map((h) => h.id)).toEqual(['2', '3']);
    expect(quotableHighlights([{ ...hl('5', 10), text: `${'a '.repeat(30)}\n\n  b` }])).toHaveLength(1);
  });
  it('picks by the seed, the same every time, and says nothing when none qualifies', () => {
    const list = [hl('1', 50), hl('2', 60), hl('3', 70)];
    expect(pickHighlight(book('9', 'Coast'), list, 0.62, 4)).toMatchObject({ bookId: '9', bookTitle: 'Coast', percentage: 0.62, highlightId: '2' });
    expect(pickHighlight(book('9'), list, 0.62, 4)).toEqual(pickHighlight(book('9'), list, 0.62, 4));
    expect(pickHighlight(book('9'), [hl('1', 10)], 0.5, 1)).toBeNull();
  });
  it('rings the books from the seed', () => {
    expect(ringFrom([1, 2, 3], 4)).toEqual([2, 3, 1]);
    expect(ringFrom([], 4)).toEqual([]);
  });
  it('uses the highlight when no story has a quote, or when the seed is even', () => {
    const q = { bookId: '1', highlightId: '1', text: 't', bookTitle: 'b', percentage: 0.5 };
    expect(wantsShelfQuote(q, false, 3)).toBe(true);
    expect(wantsShelfQuote(q, true, 3)).toBe(false);
    expect(wantsShelfQuote(q, true, 4)).toBe(true);
    expect(wantsShelfQuote(undefined, false, 4)).toBe(false);
  });
});

describe('A5: the shelf row', () => {
  it('offers the book being read, even one read this morning, with its author and place', () => {
    const books = [{ ...book('1', 'Fresh'), author: 'Ann Leckie' }, book('2', 'Older'), book('3', 'Done'), book('4', 'Unstarted'), book('5', 'Dormant')];
    const progress = { 1: prog(0.42, 0.1), 2: prog(0.62, 3), 3: prog(1, 0.1), 4: prog(0, 0.1), 5: prog(0.5, 61) };
    expect(readingBookTile({ books, progress, activity: {}, now: NOW })).toMatchObject({ kind: 'book', label: 'Reading', text: 'Fresh', sub: 'Ann Leckie · 42 %' });
    expect(readingBookTile({ books: books.slice(1), progress, activity: {}, now: NOW })).toMatchObject({ text: 'Older', sub: '62 %' });
  });
  it('stops at 60 days and at a finished book', () => {
    expect(readingBookTile({ books: [book('5')], progress: { 5: prog(0.5, 60.5) }, activity: {}, now: NOW })).toBeNull();
    expect(readingBookTile({ books: [book('5')], progress: { 5: prog(0.5, 59) }, activity: {}, now: NOW })).not.toBeNull();
    expect(readingBookTile({ books: [book('5')], progress: { 5: prog(0.999, 1) }, activity: {}, now: NOW })).toBeNull();
  });
  it('shows the book tile, and none when there is nothing', () => {
    const input = { books: [book('2')], progress: { 2: prog(0.5, 4) }, activity: {}, now: NOW };
    expect(shelfTiles(input).map((t) => t.kind)).toEqual(['book']);
    expect(shelfTiles({ ...input, books: [] })).toEqual([]);
  });
});

describe('On air and On screen', () => {
  const ep = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: `T${id}`, feed_id: '1', feed: { title: 'Show' }, duration: 1800, progress: null, ...extra }) as never;
  const item = (id: string) => ({ id, kind: 'episode' }) as never;
  it('On air is the episode in play or first in Up next, never a story', () => {
    expect(onAirTile({ player: { item: item('7'), entry: ep('3'), kind: 'episode', position: 600, duration: 1800 } })).toMatchObject({ kind: 'air', label: 'On air', text: 'T3', sub: 'Show · 20 min left', itemId: '7' });
    expect(onAirTile({ player: { item: item('7'), entry: ep('3'), kind: 'story', position: 0, duration: 0 } })).toBeNull();
    expect(onAirTile({ player: null })).toBeNull();
  });
  it('On screen prefers the loaded video, else the latest in-progress one', () => {
    const v = (id: string, secs: number, at: number) => ep(id, { progress: { seconds: secs, duration: 1000, fraction: secs / 1000, updated_at: at } });
    const later = [{ id: '1', entry: v('1', 100, 5) }, { id: '2', entry: v('2', 3, 9) }, { id: '3', entry: v('3', 980, 9) }] as never[];
    expect(onScreenTile({ watchLater: later, newVideos: [v('4', 200, 8)] })).toMatchObject({ text: 'T4', sub: 'Show · 14 min left' });
    expect(onScreenTile({ watchLater: later })).toMatchObject({ text: 'T1' });
    expect(onScreenTile({ video: { entry: ep('9'), position: 10, duration: 600 }, watchLater: later })).toMatchObject({ text: 'T9' });
    expect(onScreenTile({ watchLater: [later[1], later[2]] })).toBeNull();
  });
  it('orders book, air, screen', () => {
    const input = { books: [book('2')], progress: { 2: prog(0.5, 4) }, activity: {}, now: NOW, player: { item: item('1'), entry: ep('1'), kind: 'episode', position: 0, duration: 600 }, video: { entry: ep('2'), position: 5, duration: 100 } };
    expect(shelfTiles(input).map((t) => t.kind)).toEqual(['book', 'air', 'screen']);
  });
});
