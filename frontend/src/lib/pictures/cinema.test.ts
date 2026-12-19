/**
 * @file cinema.test.ts
 * @description The cinema's model: playing only with a video loaded, the reel at the video's place (or where the first one in Watch later was left), up to eight cans in their channel's hue, up to eight tickets, the screen's hue, the events it plays, and what a press on the screen does.
 */
import { describe, expect, it } from 'vitest';
import type { Entry, QueueItem } from '@/types/api';
import { MAX_CANS, MAX_TICKETS, cinemaEvents, cinemaModel, cinemaPress } from './cinema';

const entry = (id: string, o: { feed?: number; fraction?: number; duration?: number } = {}) =>
  ({ id, feed_id: o.feed ?? id, duration: o.duration ?? 600, progress: o.fraction ? { fraction: o.fraction } : null }) as unknown as Entry;
const queued = (id: string, o: { feed?: number; fraction?: number } = {}): Pick<QueueItem, 'entry'> => ({ entry: entry(id, o) });

const idle = { entry: null, playing: false, position: 0, duration: 0 };
const base = { video: idle, later: [] as Pick<QueueItem, 'entry'>[], newCount: 0, hueOf: (id: string) => (Number(id) % 2 ? ('blue' as const) : ('green' as const)) };

describe('cinemaModel', () => {
  it('plays only with a video loaded', () => {
    expect(cinemaModel({ ...base, video: { entry: entry('1'), playing: true, position: 10, duration: 100 } }).playing).toBe(true);
    expect(cinemaModel({ ...base, video: { entry: entry('1'), playing: false, position: 10, duration: 100 } })).toMatchObject({ playing: false, loaded: true });
    expect(cinemaModel({ ...base, video: { ...idle, playing: true } })).toMatchObject({ playing: false, loaded: false });
  });

  it('puts the reel at the video, rounded to a whole percent, and clamps it', () => {
    expect(cinemaModel({ ...base, video: { entry: entry('1'), playing: true, position: 333, duration: 1000 } }).pct).toBe(0.33);
    expect(cinemaModel({ ...base, video: { entry: entry('1'), playing: true, position: 2000, duration: 1000 } }).pct).toBe(1);
    expect(cinemaModel({ ...base, video: { entry: entry('1', { duration: 200 }), playing: true, position: 50, duration: 0 } }).pct).toBe(0.25);
  });

  it('with nothing loaded, rests the reel where the first video in Watch later was left', () => {
    expect(cinemaModel({ ...base, later: [queued('1', { fraction: 0.4 })] }).pct).toBe(0.4);
    expect(cinemaModel(base).pct).toBe(0);
  });

  it('shows a can per video in its channel hue, at most eight, and ignores rows without a video', () => {
    const later = Array.from({ length: 12 }, (_, i) => queued(String(i + 1)));
    const m = cinemaModel({ ...base, later });
    expect(m.cans).toHaveLength(MAX_CANS);
    expect(m.cans.slice(0, 2)).toEqual(['blue', 'green']);
    expect(cinemaModel({ ...base, later: [{ entry: null }, queued('2')] }).cans).toEqual(['green']);
  });

  it('shows a ticket per new video, at most eight', () => {
    expect(cinemaModel({ ...base, newCount: 3 }).tickets).toBe(3);
    expect(cinemaModel({ ...base, newCount: 40 }).tickets).toBe(MAX_TICKETS);
    expect(cinemaModel({ ...base, newCount: -2 }).tickets).toBe(0);
  });

  it('takes the screen hue from the loaded video, else the first in Watch later, else blue', () => {
    expect(cinemaModel({ ...base, video: { entry: entry('2'), playing: false, position: 0, duration: 0 }, later: [queued('1')] }).hue).toBe('green');
    expect(cinemaModel({ ...base, later: [queued('1')] }).hue).toBe('blue');
    expect(cinemaModel({ ...base, later: [queued('4')] }).hue).toBe('green');
    expect(cinemaModel(base).hue).toBe('blue');
  });
});

describe('cinemaEvents', () => {
  it('sees a new can and new tickets', () => {
    const a = cinemaModel({ ...base, later: [queued('1')], newCount: 1 });
    const b = cinemaModel({ ...base, later: [queued('1'), queued('2')], newCount: 3 });
    expect(cinemaEvents(a, b)).toEqual({ can: true, ticket: true });
    expect(cinemaEvents(b, a)).toEqual({ can: false, ticket: false });
  });
});

describe('cinemaPress', () => {
  it('toggles a loaded video, else opens the first in Watch later, else does nothing', () => {
    expect(cinemaPress(true, [])).toEqual({ do: 'toggle' });
    expect(cinemaPress(false, [queued('5')])).toMatchObject({ do: 'open', entry: { id: '5' } });
    expect(cinemaPress(false, [])).toBeNull();
  });
});
