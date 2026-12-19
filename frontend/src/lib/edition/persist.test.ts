import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEYS } from '../storage-keys';
import { bindPages, cachePages } from './binder';
import { gridOf } from './grid';
import { EDITION_CHANGED, fromServer, loadBinding, loadToday, saveToday } from './persist';
import { makeBinding } from './test-fixtures';
import type { EditionBinding, ServerEdition, TodayMeta } from './types';

const meta: TodayMeta = { newCount: 2, nextBindAt: 1_800_000_000_000, evening: true, weekend: false, finishedFeeds: ['100'], weightedFeeds: 1, heldForTomorrow: [{ id: '7', feedId: '100' }] };
const saveBinding = (b: EditionBinding) => saveToday({ binding: b, etag: '"e1"', meta });

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('persist', () => {
  const b = makeBinding({ count: 60 });

  it('round-trips a binding with its ETag and what the server said beside it', () => {
    expect(saveBinding(b)).toBe(true);
    expect(loadBinding()).toEqual(b);
    expect(loadToday()).toEqual({ binding: b, etag: '"e1"', meta });
  });

  it('round-trips a page cache and addedAt', () => {
    const grid = gridOf(6, 4);
    const withCache = { ...cachePages(b, grid, bindPages(b, grid, { read: new Set() })), addedAt: 123, opened: ['1', '2'], anchor: '5', quoteStoryId: '7' };
    saveBinding(withCache);
    expect(loadBinding()).toEqual(withCache);
  });

  it('round-trips the editor\'s note, and reads the edition without it when it is malformed', () => {
    const ai = { note: [{ text: 'Rain all week.', ids: ['1'], para: 0 }, { text: 'Trains run late.', ids: ['2'], para: 1 }], model: 'Qwen3.5 4B', done: true };
    saveBinding({ ...b, ai });
    expect(loadBinding()?.ai).toEqual(ai);
    localStorage.setItem(KEYS.today, JSON.stringify({ binding: { ...b, ai: { note: 'nope' } } }));
    const back = loadBinding();
    expect(back).not.toBeNull();
    expect(back?.ai).toBeUndefined();
    // A stored `ai` of another shape counts as no note; the edition still reads.
    localStorage.setItem(KEYS.today, JSON.stringify({ binding: { ...b, ai: { cover: [{ text: 'Old.', ids: ['1'] }], sections: {}, model: 'm', done: true } } }));
    expect(loadBinding()?.ai).toBeUndefined();
  });

  it('is null when nothing is stored', () => {
    expect(loadBinding()).toBeNull();
  });

  it('is null for corrupt data', () => {
    for (const raw of ['{', 'null', '42', '{"v":2}', JSON.stringify({ ...b, sections: 'x' }), JSON.stringify({ ...b, date: 5 }), JSON.stringify({ ...b, cards: { 1: { id: 'x' } } })]) {
      localStorage.setItem(KEYS.today, raw.startsWith('{"') && raw !== '{"v":2}' ? JSON.stringify({ binding: JSON.parse(raw) }) : raw);
      expect(loadBinding()).toBeNull();
    }
  });

  it('is null when a section names a story with no card', () => {
    const bad = { ...b, sections: [{ ...b.sections[0], storyIds: [...b.sections[0].storyIds, 999999] }, ...b.sections.slice(1)] };
    localStorage.setItem(KEYS.today, JSON.stringify({ binding: bad }));
    expect(loadBinding()).toBeNull();
  });

  it('fills in optional fields and drops a bad page cache', () => {
    // Undefined fields are left out of the JSON, so a save can lack them.
    const rest = { ...b, opened: undefined, anchor: undefined, quoteStoryId: undefined };
    localStorage.setItem(KEYS.today, JSON.stringify({ binding: { ...rest, pageCache: { '6x4': { v: 1 } } } }));
    expect(loadBinding()).toMatchObject({ opened: [], anchor: null, quoteStoryId: null, pageCache: {} });
  });

  it('tells the page after a save', () => {
    const seen = vi.fn();
    window.addEventListener(EDITION_CHANGED, seen);
    saveBinding(b);
    window.removeEventListener(EDITION_CHANGED, seen);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('follows the quota ladder: without the page cache, then without excerpts, then it gives up', () => {
    const grid = gridOf(6, 4);
    const full = cachePages(b, grid, bindPages(b, grid, { read: new Set() }));
    const fullSize = JSON.stringify(full).length;
    const fullSize2 = JSON.stringify({ binding: full, etag: '"e1"', meta }).length;
    const noCacheSize = JSON.stringify({ binding: { ...full, pageCache: {} }, etag: '"e1"', meta }).length;
    const real = Storage.prototype.setItem;

    void fullSize;
    let limit = fullSize2 - 1;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (value.length > limit) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, key, value);
    });

    expect(saveBinding(full)).toBe(true);
    expect(defined(loadBinding()).pageCache).toEqual({});
    expect(defined(loadBinding()).cards[full.sections[0].storyIds[0]].excerpt).not.toBe('');

    localStorage.clear();
    limit = noCacheSize - 1;
    expect(saveBinding(full)).toBe(true);
    const slim = defined(loadBinding());
    expect(slim.pageCache).toEqual({});
    expect(Object.values(slim.cards).every((c) => c.excerpt === '')).toBe(true);
    expect(slim.sections).toEqual(full.sections);

    localStorage.clear();
    limit = 10;
    const events = vi.fn();
    window.addEventListener(EDITION_CHANGED, events);
    expect(saveBinding(full)).toBe(false);
    window.removeEventListener(EDITION_CHANGED, events);
    expect(events).not.toHaveBeenCalled();
    expect(loadBinding()).toBeNull();
    spy.mockRestore();
  });
});

describe('fromServer', () => {
  const b = makeBinding({ count: 40 });
  const server = (over: Partial<ServerEdition> = {}): ServerEdition => ({
    id: String(b.boundAt), boundAt: b.boundAt, date: b.date, period: b.date, kind: 'morning', manual: false, seed: b.seed, held: [], sections: b.sections, cards: b.cards, ai: null, ...over,
  });
  const first = b.sections[0].storyIds[0];

  it('takes the server’s edition with empty device fields', () => {
    const got = fromServer(server({ lead: first, held: [first], addedAt: 5 }), null);
    expect(got).toMatchObject({ v: 1, date: b.date, boundAt: b.boundAt, seed: b.seed, lead: first, held: [first], addedAt: 5, opened: [], quoteStoryId: null, anchor: null, pageCache: {} });
    expect(got.kind).toBeUndefined();
    expect(fromServer(server({ kind: 'evening', period: `${b.date}@evening`, since: 3 }), null)).toMatchObject({ kind: 'evening', period: `${b.date}@evening`, since: 3 });
  });

  it('keeps this device’s fields for the same edition, and its page plans while the sections are the same', () => {
    const grid = gridOf(6, 4);
    const mine = { ...cachePages(b, grid, bindPages(b, grid, { read: new Set() })), opened: [first], anchor: first, quoteStoryId: first };
    const same = fromServer(server(), mine);
    expect(same).toMatchObject({ opened: [first], anchor: first, quoteStoryId: first });
    expect(same.pageCache).toEqual(mine.pageCache);
    const held = fromServer(server({ sections: b.sections.map((s, i) => (i === 0 ? { ...s, storyIds: s.storyIds.slice(1) } : s)), cards: Object.fromEntries(Object.entries(b.cards).filter(([id]) => id !== first)) }), mine);
    expect(held).toMatchObject({ opened: [], anchor: null, quoteStoryId: null, pageCache: {} });
    expect(fromServer(server({ boundAt: b.boundAt + 1 }), mine)).toMatchObject({ opened: [], pageCache: {} });
  });
});

/** Narrows a value the test has just arranged to exist; a miss fails the test with a clear message instead of a TypeError later. */
function defined<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value');
  return value;
}
