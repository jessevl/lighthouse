import { describe, expect, it } from 'vitest';
import type { TvChannel } from '@/types/api';
import { parsePrefs } from './prefs';
import { dayPartOf, suggestionsOf } from './suggest';

const ch = (id: string, group: TvChannel['group']): TvChannel => ({ id, name: id, group, language: 'eng', logo: '', quality: '', streams: ['https://x.example/a.m3u8'] });
const all = [ch('earth', 'nature'), ch('wild', 'nature'), ch('hit', 'knowledge'), ch('gear', 'travel'), ch('fire', 'cosy'), ch('sea', 'cosy'), ch('bbc', 'news')];

describe('what TV offers before a channel is on', () => {
  it('knows the part of the day', () => {
    expect(dayPartOf(new Date(2026, 10, 12, 7))).toBe('morning');
    expect(dayPartOf(new Date(2026, 10, 12, 14))).toBe('day');
    expect(dayPartOf(new Date(2026, 10, 12, 20))).toBe('evening');
    expect(dayPartOf(new Date(2026, 10, 12, 1))).toBe('night');
  });

  it('offers the news in the morning and the slow shelf at night, preferring what has something on', () => {
    expect(suggestionsOf(all, null, 'morning', 0, 0).map((c) => c.id)).toEqual(['bbc', 'earth', 'hit']);
    expect(suggestionsOf(all, null, 'night', 0, 0).map((c) => c.id)).toEqual(['fire', 'sea', 'earth']);
    const guide = { checked_at: 0, programmes: { wild: [{ start: 0, stop: 100, title: 'On' }] } };
    expect(suggestionsOf(all, guide, 'evening', 0, 50)[0].id).toBe('wild');
    expect(suggestionsOf([ch('bbc', 'news')], null, 'night', 3, 0).map((c) => c.id)).toEqual(['bbc']);
  });

  it('reads the kept choices leniently', () => {
    expect(parsePrefs('{"volume":0.4,"favourites":["a",3],"view":"guide","lights":true}')).toEqual({ volume: 0.4, muted: false, favourites: ['a'], last: null, captions: false, view: 'guide' });
    expect(parsePrefs('nonsense').volume).toBe(0.8);
    expect(parsePrefs(null).view).toBe('channels');
  });
});
