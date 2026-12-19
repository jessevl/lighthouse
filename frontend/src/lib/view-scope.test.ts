import { describe, expect, it } from 'vitest';
import { isFrontScope, resolveArrange, resolveView, scopeKeyOf } from './view-scope';

const defaults = { defaultViewMode: 'list', defaultOpenMode: 'beside' } as const;

describe('scopeKeyOf', () => {
  it('names each view', () => {
    expect(scopeKeyOf({})).toBe('home');
    expect(scopeKeyOf({ feedId: '4' })).toBe('feed:4');
    expect(scopeKeyOf({ categoryId: '2' })).toBe('category:2');
    expect(scopeKeyOf({ mediaType: 'readlater' })).toBe('readlater');
    expect(scopeKeyOf({ starred: true })).toBe('readlater');
    expect(scopeKeyOf({ mediaType: 'today' })).toBe('today');
    expect(scopeKeyOf({ mediaType: 'books' })).toBe('books');
  });
});

describe('resolveView', () => {
  it('takes the defaults for a scope with no choice', () => {
    expect(resolveView('feed:1', {}, defaults)).toEqual({ layout: 'list', open: 'beside' });
    expect(resolveView('home', {}, { defaultViewMode: 'cards', defaultOpenMode: 'full' })).toEqual({ layout: 'cards', open: 'full' });
  });

  it('uses the stored choice', () => {
    expect(resolveView('home', { home: { layout: 'cards', open: 'full' } }, defaults)).toEqual({ layout: 'cards', open: 'full' });
  });

  it('audio is always a list and video always cards, and video defaults to cards', () => {
    expect(resolveView('audio', { audio: { layout: 'cards', open: 'full' } }, defaults)).toEqual({ layout: 'list', open: 'full' });
    expect(resolveView('video', { video: { layout: 'list', open: 'beside' } }, defaults)).toEqual({ layout: 'cards', open: 'beside' });
    expect(resolveView('video', {}, defaults).layout).toBe('cards');
    expect(resolveView('audio', {}, { defaultViewMode: 'cards', defaultOpenMode: 'beside' }).layout).toBe('list');
  });
});

describe('resolveArrange', () => {
  it('is always a front page for All feeds, folders and feeds', () => {
    expect(resolveArrange('home')).toBe('front');
    expect(resolveArrange('category:2')).toBe('front');
    expect(resolveArrange('feed:4')).toBe('front');
  });

  it('keeps Read later, Today and the other sections plain', () => {
    for (const scope of ['readlater', 'today', 'books', 'listen', 'watch', 'feeds']) {
      expect(isFrontScope(scope)).toBe(false);
      expect(resolveArrange(scope)).toBe('plain');
    }
  });
});
