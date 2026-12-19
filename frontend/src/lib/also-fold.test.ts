import { describe, expect, it } from 'vitest';
import { alsoSources, foldAlso, shortSource } from './also-fold';
import type { Entry } from '@/types/api';

const e = (id: string, feed: string, also: string[] = []): Entry =>
  ({ id, feed_id: feed, also: also.map((a) => ({ id: a, feed_id: `f-${a}`, feed_title: `Feed ${a}`, title: a })) }) as unknown as Entry;

describe('foldAlso', () => {
  it('keeps the first story of a group and drops the later ones', () => {
    const list = [e('a', 'f1', ['b', 'c']), e('x', 'f9'), e('b', 'f2', ['a', 'c']), e('c', 'f3', ['a', 'b'])];
    expect(foldAlso(list).map((s) => s.id)).toEqual(['a', 'x']);
  });
  it('returns the same list when nothing folds', () => {
    const list = [e('a', 'f1'), e('b', 'f2')];
    expect(foldAlso(list)).toBe(list);
  });
  it('names each other feed once', () => {
    const story = { feed_id: 'f1', also: [{ id: 'b', feed_id: 'f2', feed_title: 'NOS', title: '' }, { id: 'c', feed_id: 'f2', feed_title: 'NOS', title: '' }, { id: 'd', feed_id: 'f1', feed_title: 'Self', title: '' }] };
    expect(alsoSources(story).map((a) => a.id)).toEqual(['b']);
  });
  it('shortens long feed names', () => {
    expect(shortSource('tagesschau.de - Die Nachrichten der ARD')).toBe('tagesschau.de');
    expect(shortSource('BBC News')).toBe('BBC News');
  });
});
