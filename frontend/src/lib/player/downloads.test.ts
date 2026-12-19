import { describe, expect, it } from 'vitest';
import type { Entry, QueueItem } from '@/types/api';
import { MAX_AUTO_DOWNLOADS } from '@/stores/settings';
import { autoTargets, connectionAllows, PLAYED_KEEP_MS, stillDeclined, toRemove } from './downloads';
import type { DownloadRecord } from './local';

const row = (id: string, kind: QueueItem['kind'] = 'episode', feed = '1'): QueueItem => ({
  id,
  queue: 'up_next',
  kind,
  entry_id: id,
  ref: '',
  title: `Episode ${id}`,
  position: Number(id),
  added_at: 0,
  entry: { id, feed_id: feed, title: `Episode ${id}` } as Entry,
});

describe('which downloads to start', () => {
  it('takes the first N episodes of Up next, leaving stories out', () => {
    const queue = [row('1'), row('2', 'story'), row('3', 'story'), row('4'), row('5'), row('6')];
    expect(autoTargets(queue, 3, () => undefined).map((e) => e.id)).toEqual(['1', '4', '5']);
    expect(autoTargets(queue, 0, () => undefined)).toEqual([]);
  });

  it('leaves out the shows that keep nothing, and counts only what it takes', () => {
    const queue = [row('1', 'episode', '7'), row('2', 'episode', '8'), row('3', 'episode', '8')];
    const keepOf = (feed: string) => (feed === '7' ? ('none' as const) : ('queue' as const));
    expect(autoTargets(queue, 2, keepOf).map((e) => e.id)).toEqual(['2', '3']);
  });

  it('never takes more than the Settings control allows', () => {
    const queue = Array.from({ length: 30 }, (_, i) => row(String(i + 1)));
    expect(autoTargets(queue, 20, () => undefined)).toHaveLength(MAX_AUTO_DOWNLOADS);
  });

  it('leaves alone an episode whose download was removed by hand, and takes the next one instead', () => {
    const queue = [row('1'), row('2'), row('3')];
    expect(autoTargets(queue, 2, () => undefined, new Set(['1'])).map((e) => e.id)).toEqual(['2', '3']);
  });

  it('forgets a "removed by hand" once the episode has left Up next', () => {
    expect(stillDeclined(['1', '2', '2', '3'], new Set(['2', '3', '9']))).toEqual(['2', '3']);
    expect(stillDeclined([], new Set(['1']))).toEqual([]);
  });
});

describe('Wi-Fi only', () => {
  it('stops on a cellular connection or a slow one', () => {
    expect(connectionAllows(true, { type: 'cellular' })).toBe(false);
    expect(connectionAllows(true, { effectiveType: '3g' })).toBe(false);
    expect(connectionAllows(true, { effectiveType: '2g' })).toBe(false);
    expect(connectionAllows(true, { type: 'wifi', effectiveType: '4g' })).toBe(true);
  });

  it('lets everything through when the setting is off', () => {
    expect(connectionAllows(false, { type: 'cellular' })).toBe(true);
    expect(connectionAllows(false, null, true)).toBe(true);
  });

  it('when the browser cannot tell: a desktop goes ahead, a phone waits', () => {
    expect(connectionAllows(true, undefined)).toBe(true);
    expect(connectionAllows(true, null, false)).toBe(true);
    expect(connectionAllows(true, null, true)).toBe(false);
  });
});

describe('which downloads to remove', () => {
  const rec = (entry_id: string, patch: Partial<DownloadRecord> = {}): DownloadRecord => ({ entry_id, feed_id: '1', published: Number(entry_id), playedAt: null, manual: false, ...patch });
  const now = 10 * PLAYED_KEEP_MS;
  const ctx = (keep: 'none' | 'latest2' | 'queue' | undefined, inQueue: string[] = []) => ({ now, inQueue: new Set(inQueue), keepOf: () => keep });

  it('an episode goes 24 hours after it was played, not before', () => {
    const records = { 11: rec('1', { playedAt: now - PLAYED_KEEP_MS - 1 }), 12: rec('2', { playedAt: now - 1000 }) };
    expect(toRemove(records, ctx(undefined))).toEqual(['11']);
  });

  it('latest2 keeps the two newest episodes of the show even when played', () => {
    const old = now - PLAYED_KEEP_MS - 1;
    const records = {
      11: rec('1', { playedAt: old, published: 1 }),
      12: rec('2', { playedAt: old, published: 2 }),
      13: rec('3', { playedAt: old, published: 3 }),
    };
    expect(toRemove(records, ctx('latest2'))).toEqual(['11']);
  });

  it('an unplayed episode that left Up next goes 24 hours later, unless it was asked for by hand', () => {
    const gone = now - PLAYED_KEEP_MS - 1;
    const records = { 11: rec('1', { leftAt: gone }), 12: rec('2', { leftAt: gone }), 13: rec('3', { manual: true, leftAt: gone }), 14: rec('4', { leftAt: now - 1000 }), 15: rec('5') };
    expect(toRemove(records, ctx('queue', ['2']))).toEqual(['11']);
  });

  it('latest2 keeps the newest two even when they left Up next', () => {
    const gone = now - PLAYED_KEEP_MS - 1;
    const records = { 11: rec('1', { leftAt: gone, published: 1 }), 12: rec('2', { leftAt: gone, published: 2 }), 13: rec('3', { leftAt: gone, published: 3 }) };
    expect(toRemove(records, ctx('latest2'))).toEqual(['11']);
  });

  it('a download made by hand stays until it is played, whatever the show keeps and wherever it is', () => {
    const longAgo = now - 5 * PLAYED_KEEP_MS;
    const records = { 11: rec('1', { manual: true }), 12: rec('2', { manual: true, leftAt: longAgo }), 13: rec('3', { manual: true, leftAt: longAgo, published: 0 }) };
    for (const keep of ['none', 'queue', 'latest2', undefined] as const) {
      expect(toRemove(records, ctx(keep))).toEqual([]);
      expect(toRemove(records, ctx(keep, ['1', '2', '3']))).toEqual([]);
    }
  });

  it('a download made by hand goes 24 hours after it was played', () => {
    const records = { 11: rec('1', { manual: true, playedAt: now - PLAYED_KEEP_MS - 1 }), 12: rec('2', { manual: true, playedAt: now - 1000 }) };
    expect(toRemove(records, ctx('queue'))).toEqual(['11']);
  });
});
