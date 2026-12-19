import { describe, expect, it } from 'vitest';
import type { Entry, QueueItem } from '@/types/api';
import { cadence, clock, endsAround, episodeDate, formatSpan, groupByDay, itemSeconds, onAirOf, plainNotes, queueOrderWithBand, rowsBelowBand, secondsLeft, speedLabel, stepValue, timeLeftLabel, typicalLength, whenLabel } from './model';

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe('time left at speed', () => {
  it('divides what remains by the show speed', () => {
    expect(secondsLeft(3000, 0, 1.5)).toBe(2000);
    expect(secondsLeft(3000, 1500, 1.25)).toBe(1200);
  });
  it('never goes below zero and is zero when the length is unknown', () => {
    expect(secondsLeft(600, 900, 1)).toBe(0);
    expect(secondsLeft(0, 0, 1)).toBe(0);
  });
  it('reads "left" only once started', () => {
    expect(timeLeftLabel(1500, true)).toBe('25 min left');
    expect(timeLeftLabel(1560, false)).toBe('26 min');
    expect(timeLeftLabel(0, false)).toBe('');
  });
  it('rounds up and uses hours', () => {
    expect(formatSpan(61)).toBe('2 min');
    expect(formatSpan(3840)).toBe('1 h 4 min');
    expect(formatSpan(9360)).toBe('2 h 36 min');
  });
  it("uses the speed of the item's show", () => {
    const item = { id: '1', kind: 'episode', entry: { feed_id: '7', duration: 3600, progress: { seconds: 600 } } } as unknown as QueueItem;
    expect(itemSeconds(item, (id) => (id === '7' ? 2 : 1))).toBe(1500);
  });
});

describe('ends around', () => {
  it('adds the remaining time to now', () => {
    expect(endsAround(at(2026, 10, 28, 19, 4), 9360)).toBe('21:40');
  });
  it('says tomorrow past midnight', () => {
    expect(endsAround(at(2026, 10, 28, 23, 30), 3600)).toBe('00:30 tomorrow');
  });
  it('is now when nothing is left', () => {
    expect(endsAround(at(2026, 10, 28, 8, 5), 0)).toBe('08:05');
  });
});

describe('grouping by day', () => {
  const now = at(2026, 10, 28, 9);
  const items = [
    { id: '1', t: at(2026, 10, 28, 7) },
    { id: '2', t: at(2026, 10, 27, 20) },
    { id: '3', t: at(2026, 10, 24, 10) },
    { id: '4', t: at(2026, 10, 28, 8) },
    { id: '5', t: at(2026, 10, 10, 8) },
  ];
  it('groups Today, Yesterday, This week and Earlier, newest first', () => {
    const groups = groupByDay(items, (i) => i.t, now);
    expect(groups.map((g) => g.label)).toEqual(['Today', 'Yesterday', 'This week', 'Earlier']);
    expect(groups[0].items.map((i) => i.id)).toEqual(['4', '1']);
    expect(groups[3].items.map((i) => i.id)).toEqual(['5']);
  });
  it('leaves empty groups out', () => {
    expect(groupByDay([items[1]], (i) => i.t, now).map((g) => g.label)).toEqual(['Yesterday']);
  });
  it('labels how long ago', () => {
    expect(whenLabel(at(2026, 10, 27), now)).toBe('yesterday');
    expect(whenLabel(at(2026, 10, 25), now)).toBe('Sunday');
    expect(whenLabel(at(2026, 10, 18), now)).toBe('last week');
    expect(whenLabel(at(2026, 9, 21), now)).toBe('21 Sep');
  });
});

describe('cadence', () => {
  it('finds every other Tuesday', () => {
    expect(cadence([at(2026, 10, 20), at(2026, 10, 6), at(2026, 9, 22), at(2026, 9, 8)])).toBe('Every other Tuesday');
  });
  it('finds weekly and daily', () => {
    expect(cadence([at(2026, 10, 27), at(2026, 10, 20), at(2026, 10, 13), at(2026, 10, 6)])).toBe('Every Tuesday');
    expect(cadence([at(2026, 10, 27), at(2026, 10, 26), at(2026, 10, 25), at(2026, 10, 24)])).toBe('Daily');
  });
  it('says nothing about fewer than three episodes', () => {
    expect(cadence([at(2026, 10, 27), at(2026, 10, 20)])).toBe('');
  });
  it('gives a typical length', () => {
    expect(typicalLength([3000, 3100, 2900])).toBe('about 50 min');
    expect(typicalLength([0, 0])).toBe('');
  });
});

describe('steppers', () => {
  it('steps the speed by 0.05 without float drift', () => {
    expect(stepValue(1.2, 0.05, 1, 0.5, 3)).toBe(1.25);
    expect(stepValue(0.5, 0.05, -1, 0.5, 3)).toBe(0.5);
    expect(speedLabel(1.25)).toBe('1.25×');
    expect(speedLabel(1)).toBe('1×');
  });
  it('steps skips by 5 s', () => {
    expect(stepValue(45, 5, 1, 0, 600)).toBe(50);
    expect(clock(45)).toBe('0:45');
    expect(clock(125)).toBe('2:05');
  });
});

describe('episode rows', () => {
  it('dates an episode by when it was published, with the year once it is not this one', () => {
    expect(episodeDate(at(2026, 10, 12), at(2026, 10, 28))).toBe('12 Oct');
    expect(episodeDate(at(2024, 3, 5), at(2026, 10, 28))).toBe('5 Mar 2024');
    expect(episodeDate(0, at(2026, 10, 28))).toBe('');
  });
  it('reads the notes as plain text, breaks and entities included, and cuts them short', () => {
    expect(plainNotes('<p>Why did&nbsp;Suez<br>matter?</p><p>Tom &amp; Dominic&#39;s view</p>')).toBe("Why did Suez matter? Tom & Dominic's view");
    expect(plainNotes('<p>' + 'a'.repeat(30) + '</p>', 10)).toBe('aaaaaaa…');
    expect(plainNotes(undefined)).toBe('');
  });
});

describe('onAirOf', () => {
  const entry = (id: string, duration = 3600) => ({ id, feed_id: '7', duration, published_at: '2026-10-30T08:00:00Z', progress: { fraction: 0.25, seconds: 900 } }) as unknown as Entry;
  const queued = (id: string, e: Entry, kind: 'episode' | 'story' = 'episode') => ({ id, kind, entry: e, entry_id: e.id }) as unknown as QueueItem;
  const idle = { item: null, entry: null, kind: null, playing: false, position: 0, duration: 0, rate: 1 };

  it('is the loaded episode, with its place and the time left at its speed', () => {
    const e = entry('1');
    const a = onAirOf({ ...idle, item: queued('5', e), entry: e, kind: 'episode', playing: true, position: 1800, duration: 3600, rate: 2 }, [], () => 1);
    expect(a).toMatchObject({ loaded: true, playing: true, itemId: '5', fraction: 0.5, left: 900 });
  });
  it('else the first episode in Up next, left where it was', () => {
    const a = onAirOf(idle, [queued('2', entry('2'), 'story'), queued('3', entry('3'))], () => 1);
    expect(a).toMatchObject({ loaded: false, playing: false, itemId: '3', fraction: 0.25, left: 2700 });
  });
  it('is nothing when only stories wait, or the player holds a story', () => {
    expect(onAirOf(idle, [queued('2', entry('2'), 'story')], () => 1)).toBeNull();
    const e = entry('4');
    expect(onAirOf({ ...idle, item: queued('6', e, 'story'), entry: e, kind: 'story' }, [], () => 1)).toBeNull();
  });
});

describe('the list below the band', () => {
  const q = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  it('leaves out the band item and keeps the rest in order', () => {
    expect(rowsBelowBand(q, 'a').map((i) => i.id)).toEqual(['b', 'c']);
    expect(rowsBelowBand(q, undefined).map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });
  it('puts the band item back where it was after a reorder', () => {
    expect(queueOrderWithBand(q, 'a', ['c', 'b'])).toEqual(['a', 'c', 'b']);
    expect(queueOrderWithBand(q, 'b', ['c', 'a'])).toEqual(['c', 'b', 'a']);
    expect(queueOrderWithBand(q, undefined, ['c', 'b', 'a'])).toEqual(['c', 'b', 'a']);
  });
});
