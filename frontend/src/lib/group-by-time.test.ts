import { describe, expect, it } from 'vitest';
import { groupByTime, groupIdFor, runsOldestFirst, sinceLabel } from './group-by-time';

// Saturday 14 March 2026, 15:00 local.
const NOW = new Date(2026, 2, 14, 15, 0);
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);
const story = (date: Date) => ({ published_at: date.toISOString() });

describe('groupIdFor', () => {
  it('splits today at 05:00, 12:00 and 17:00', () => {
    expect(groupIdFor(at(2026, 3, 14, 0, 0), NOW)).toBe('overnight');
    expect(groupIdFor(at(2026, 3, 14, 4, 59), NOW)).toBe('overnight');
    expect(groupIdFor(at(2026, 3, 14, 5, 0), NOW)).toBe('morning');
    expect(groupIdFor(at(2026, 3, 14, 11, 59), NOW)).toBe('morning');
    expect(groupIdFor(at(2026, 3, 14, 12, 0), NOW)).toBe('afternoon');
    expect(groupIdFor(at(2026, 3, 14, 16, 59), NOW)).toBe('afternoon');
    expect(groupIdFor(at(2026, 3, 14, 17, 0), NOW)).toBe('evening');
    expect(groupIdFor(at(2026, 3, 14, 23, 59), NOW)).toBe('evening');
  });

  it('turns over at local midnight', () => {
    expect(groupIdFor(at(2026, 3, 13, 23, 59), NOW)).toBe('yesterday');
    expect(groupIdFor(at(2026, 3, 13, 0, 0), NOW)).toBe('yesterday');
    expect(groupIdFor(at(2026, 3, 12, 23, 59), NOW)).toBe('thisWeek');
  });

  it('starts the week on Monday', () => {
    expect(groupIdFor(at(2026, 3, 9, 0, 0), NOW)).toBe('thisWeek');
    expect(groupIdFor(at(2026, 3, 8, 23, 59), NOW)).toBe('lastWeek');
    expect(groupIdFor(at(2026, 3, 2, 0, 0), NOW)).toBe('lastWeek');
    expect(groupIdFor(at(2026, 3, 1, 23, 59), NOW)).toBe('older');
  });

  it('on a Monday, yesterday is still Yesterday and nothing is earlier this week', () => {
    const monday = at(2026, 3, 9, 10, 0);
    expect(groupIdFor(at(2026, 3, 8, 20, 0), monday)).toBe('yesterday');
    expect(groupIdFor(at(2026, 3, 7, 20, 0), monday)).toBe('lastWeek');
  });

  it('counts a story from the future as today', () => {
    expect(groupIdFor(at(2026, 3, 15, 9, 0), NOW)).toBe('morning');
  });
});

describe('groupByTime', () => {
  const items = [at(2026, 3, 14, 13, 30), at(2026, 3, 14, 9, 10), at(2026, 3, 14, 7, 5), at(2026, 3, 13, 22, 0), at(2026, 2, 1, 8, 0)].map(story);
  const groups = groupByTime(items, NOW);

  it('returns only non-empty groups, newest first', () => {
    expect(groups.map((g) => g.id)).toEqual(['afternoon', 'morning', 'yesterday', 'older']);
    expect(groups.map((g) => g.label)).toEqual(['This afternoon', 'This morning', 'Yesterday', 'Older']);
  });

  it('keeps input order inside a group', () => {
    expect(groups[1].items).toEqual([items[1], items[2]]);
  });

  it("gives today's groups the earliest story time and no other group", () => {
    expect(groups[1].since?.getTime()).toBe(at(2026, 3, 14, 7, 5).getTime());
    expect(groups[0].since?.getTime()).toBe(at(2026, 3, 14, 13, 30).getTime());
    expect(groups[2].since).toBeNull();
    expect(groups[3].since).toBeNull();
  });

  it('is empty for no stories', () => {
    expect(groupByTime([], NOW)).toEqual([]);
  });

  it('runs oldest group first when the list runs oldest first', () => {
    const ascending = [...items].reverse();
    const up = groupByTime(ascending, NOW);
    expect(up.map((g) => g.id)).toEqual(['older', 'yesterday', 'morning', 'afternoon']);
    expect(up.flatMap((g) => g.items)).toEqual(ascending);
  });

  it('reads in the order of a newest-first list', () => {
    expect(groups.flatMap((g) => g.items)).toEqual(items);
  });
});

describe('runsOldestFirst', () => {
  it('compares the first and the last story', () => {
    expect(runsOldestFirst([story(at(2026, 3, 1)), story(at(2026, 3, 2))])).toBe(true);
    expect(runsOldestFirst([story(at(2026, 3, 2)), story(at(2026, 3, 1))])).toBe(false);
    expect(runsOldestFirst([story(at(2026, 3, 2))])).toBe(false);
    expect(runsOldestFirst([])).toBe(false);
  });
});

describe('sinceLabel', () => {
  it('uses the 24 hour clock whatever the locale', () => {
    expect(sinceLabel(at(2026, 3, 14, 7, 5))).toBe('since 07:05');
    expect(sinceLabel(at(2026, 3, 14, 15, 5))).toBe('since 15:05');
  });
});
