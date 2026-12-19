/**
 * @file search-filters.test.ts
 * @description Typed search tokens: parsing, name resolution, parameters, and writing a chip back into the text.
 */
import { describe, expect, it } from 'vitest';
import type { Category, Feed } from '@/types/api';
import { suggestViewName, afterHours, filterParams, hasFilters, parseSearch, withAfter, withFeed, withFolder, withLater, withUnread } from './search-filters';

const feeds = [{ id: 'f1', title: 'The Verge' }, { id: 'f2', title: 'Ars Technica' }] as Feed[];
const folders = [{ id: 'c1', title: 'Dev blogs' }, { id: 'c2', title: 'News' }] as Category[];

describe('parseSearch', () => {
  it('separates words from tokens and resolves names', () => {
    const p = parseSearch('rust feed:verge in:"dev blogs" is:unread after:7d', feeds, folders);
    expect(p).toMatchObject({ text: 'rust', unread: true, afterHours: 168, feedId: 'f1', folderId: 'c1' });
  });
  it('reads in:later as Read later and keeps unknown tokens as words', () => {
    const p = parseSearch('is:starred in:later x', feeds, folders);
    expect(p.later).toBe(true);
    expect(p.text).toBe('is:starred x');
  });
  it('leaves an unresolved name empty so the list is empty', () => {
    const p = parseSearch('feed:nothing', feeds, folders);
    expect(p.feedWord).toBe('nothing');
    expect(filterParams(p).feed_id).toBe('none');
  });
  it('has no filters for plain words', () => {
    expect(hasFilters(parseSearch('just words', feeds, folders))).toBe(false);
  });
});

describe('afterHours and params', () => {
  it('reads units', () => {
    expect(afterHours('24h')).toBe(24);
    expect(afterHours('2w')).toBe(336);
    expect(afterHours('1m')).toBe(720);
    expect(afterHours('x')).toBeNull();
    expect(afterHours('0d')).toBeNull();
  });
  it('builds query parameters', () => {
    const p = parseSearch('is:unread in:later after:1d', feeds, folders);
    expect(filterParams(p, 1_000_000_000)).toEqual({ status: 'unread', starred: true, after: 1_000_000 - 86_400 });
  });
});

describe('writing tokens back', () => {
  it('toggles and replaces', () => {
    expect(withUnread('rust', true)).toBe('is:unread rust');
    expect(withUnread('is:unread rust', false)).toBe('rust');
    expect(withAfter('after:7d rust', '1m')).toBe('after:1m rust');
    expect(withAfter('after:7d rust', null)).toBe('rust');
    expect(withFeed('rust', 'The Verge')).toBe('feed:"The Verge" rust');
    expect(withFolder('in:later x', 'News')).toBe('in:News in:later x');
    expect(withLater('in:News x', true)).toBe('in:later in:News x');
    expect(withLater('in:later in:News x', false)).toBe('in:News x');
  });
});

describe('suggestViewName', () => {
  it('names a view by its filters', () => {
    expect(suggestViewName(parseSearch('is:unread feed:verge after:7d', feeds, folders))).toBe('Unread, verge, week');
  });
});
