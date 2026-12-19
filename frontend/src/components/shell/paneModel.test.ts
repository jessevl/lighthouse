import { describe, expect, it } from 'vitest';
import { READING_LIST, ROW_LABEL, TODAY_ICON, SECTION_SELECTION, barInfo, countText, currentReadingRow, sectionOf, selectionForRow, unreadOf, type ViewFilter } from './paneModel';
import type { Category, Feed, FeedCounters } from '@/types/api';

const home: ViewFilter = { feedId: null, categoryId: null, starred: false, status: 'all', mediaType: 'all' };
const feeds = [
  { id: '1', title: 'Alpha', category: { id: '10' } },
  { id: '2', title: 'Beta', category: { id: '10' } },
  { id: '3', title: 'Gamma', category: { id: '11' } },
] as unknown as Feed[];
const categories = [{ id: '10', title: 'News' }, { id: '11', title: 'Tech' }] as unknown as Category[];
const counters = { reads: {}, unreads: { 1: 4, 2: 1, 3: 7 } } as FeedCounters;

describe('currentReadingRow', () => {
  it('Today has no pane row; the list of every story is All feeds, whatever its status', () => {
    expect(currentReadingRow({ ...home, mediaType: 'today', status: 'unread' })).toBeNull();
    expect(currentReadingRow(home)).toEqual({ kind: 'row', id: 'all' });
    expect(currentReadingRow({ ...home, status: 'unread' })).toEqual({ kind: 'row', id: 'all' });
    expect(currentReadingRow({ ...home, status: 'read' })).toEqual({ kind: 'row', id: 'all' });
  });
  it('maps read later, feed and category', () => {
    expect(currentReadingRow({ ...home, mediaType: 'readlater' })).toEqual({ kind: 'row', id: 'readlater' });
    expect(currentReadingRow({ ...home, feedId: '3' })).toEqual({ kind: 'feed', id: '3' });
    expect(currentReadingRow({ ...home, categoryId: '10' })).toEqual({ kind: 'category', id: '10' });
  });
  it('has no current row in Books or the Feeds table', () => {
    expect(currentReadingRow({ ...home, mediaType: 'books', categoryId: '10' })).toBeNull();
    expect(currentReadingRow({ ...home, mediaType: 'feeds' })).toBeNull();
  });
});

describe('sections and selections', () => {
  it('maps media types to rail sections; Today is its own section', () => {
    expect(sectionOf({ mediaType: 'today' })).toBe('today');
    expect(sectionOf({ mediaType: 'all' })).toBe('feeds');
    expect(sectionOf({ mediaType: 'books' })).toBe('books');
    expect(sectionOf({ mediaType: 'readlater' })).toBe('feeds');
  });
  it('the Feeds rows are All feeds and Read later; Today has its own glyph', () => {
    expect(Object.keys(ROW_LABEL)).toEqual(['all', 'readlater']);
    expect(ROW_LABEL).toEqual({ all: 'All feeds', readlater: 'Read later' });
    expect(TODAY_ICON).toBe('edition');
  });
  it('each row selects its view: All feeds shows every story, Read later its own view', () => {
    expect(selectionForRow('all')).toEqual({ feedId: null, categoryId: null, starred: false, mediaType: 'all', status: 'all' });
    expect(READING_LIST).toMatchObject({ mediaType: 'all', status: 'all' });
    expect(SECTION_SELECTION.today).toMatchObject({ mediaType: 'today' });
    expect(SECTION_SELECTION.feeds).toMatchObject({ mediaType: 'all', status: 'all' });
    expect(selectionForRow('readlater')).toMatchObject({ mediaType: 'readlater', starred: false });
    expect(barInfo({ ...home, mediaType: 'readlater' }, feeds, categories).title).toBe('Read later');
    expect(unreadOf({ ...home, mediaType: 'readlater' }, counters, feeds)).toBeNull();
  });
});

describe('docked bar text', () => {
  it('names the view and counts its unread stories', () => {
    expect(barInfo(home, feeds, categories).title).toBe('All feeds');
    expect(barInfo({ ...home, mediaType: 'today' }, feeds, categories)).toEqual({ title: 'Today', icon: { kind: 'line', name: 'edition' } });
    expect(barInfo({ ...home, feedId: '2' }, feeds, categories).title).toBe('Beta');
    expect(barInfo({ ...home, categoryId: '11' }, feeds, categories).title).toBe('Tech');
    expect(barInfo({ ...home, mediaType: 'books' }, feeds, categories).title).toBe('Books');
    expect(unreadOf(home, counters, feeds)).toBe(12);
    expect(unreadOf({ ...home, feedId: '1' }, counters, feeds)).toBe(4);
    expect(unreadOf({ ...home, categoryId: '10' }, counters, feeds)).toBe(5);
    expect(unreadOf({ ...home, mediaType: 'today' }, counters, feeds)).toBeNull();
  });
  it('starts one level below the section while the pane docks, and names the section again when it does not', () => {
    const docked = { docked: true, booksRow: { label: 'Reading now', icon: 'books' as const } };
    expect(barInfo({ ...home, mediaType: 'books' }, feeds, categories, docked)).toEqual({ title: 'Reading now', icon: { kind: 'line', name: 'books' } });
    expect(barInfo({ ...home, mediaType: 'books' }, feeds, categories, { ...docked, docked: false }).title).toBe('Books');
    expect(barInfo({ ...home, mediaType: 'feeds' }, feeds, categories, docked)).toEqual({ title: 'Manage feeds', icon: { kind: 'line', name: 'managefeeds' } });
    expect(barInfo({ ...home, mediaType: 'feeds' }, feeds, categories).title).toBe('Feeds');
    // Views that are already below the section keep their name either way; Today has no pane.
    expect(barInfo(home, feeds, categories, docked).title).toBe('All feeds');
    expect(barInfo({ ...home, categoryId: '11' }, feeds, categories, docked).title).toBe('Tech');
    expect(barInfo({ ...home, mediaType: 'today' }, feeds, categories, docked).title).toBe('Today');
  });
  it('writes the quiet count with the date', () => {
    const day = new Date('2026-10-22T09:00:00Z');
    expect(countText(128, null, day)).toBe('128 unread · Thursday 22 October');
    expect(countText(null, 18, day)).toBe('18 kept · Thursday 22 October');
    expect(countText(null, null, day)).toBe('Thursday 22 October');
  });
});
