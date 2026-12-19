import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyRemoteProgress,
  continueStories,
  getStoryProgress,
  isFinished,
  isStarted,
  markStoryFinished,
  mergeRemote,
  saveStoryProgress,
  startedStories,
} from './story-progress';

/** The saved record for a story; fails the test with a clear message when it is missing. */
const stored = (id: string) => {
  const record = getStoryProgress(id);
  if (!record) throw new Error(`no progress saved for story ${id}`);
  return record;
};

const entry = (id: string) => ({ id, title: `Story ${id}`, feed: { id: '7', title: 'Feed' }, reading_time: 4 });

describe('story-progress', () => {
  beforeEach(() => localStorage.clear());

  it('saves and reads back a record with the entry details', () => {
    saveStoryProgress(entry('1'), 0.4, 1000);
    expect(getStoryProgress('1')).toEqual({
      id: '1', fraction: 0.4, updatedAt: 1000, title: 'Story 1', feedId: '7', feedTitle: 'Feed', readingTime: 4,
    });
    expect(getStoryProgress('2')).toBeNull();
  });

  it('clamps the fraction and replaces an earlier record', () => {
    saveStoryProgress(entry('1'), 0.2, 1);
    saveStoryProgress(entry('1'), 3, 2);
    expect(getStoryProgress('1')?.fraction).toBe(1);
    expect(JSON.parse(localStorage.getItem('lighthouse-story-progress') ?? 'null')).toHaveLength(1);
  });

  it('keeps only the 50 latest stories', () => {
    for (let i = 1; i <= 55; i++) saveStoryProgress(entry(String(i)), 0.5, i);
    expect(getStoryProgress('1')).toBeNull();
    expect(getStoryProgress('6')).not.toBeNull();
    expect(JSON.parse(localStorage.getItem('lighthouse-story-progress') ?? 'null')).toHaveLength(50);
  });

  it('starts at 5 % and finishes at 95 %', () => {
    saveStoryProgress(entry('1'), 0.04, 1);
    saveStoryProgress(entry('2'), 0.05, 2);
    saveStoryProgress(entry('3'), 0.94, 3);
    saveStoryProgress(entry('4'), 0.95, 4);
    expect(startedStories().map((r) => r.id)).toEqual(['3', '2']);
    expect(isStarted(stored('1'))).toBe(false);
    expect(isFinished(stored('4'))).toBe(true);
  });

  it('marks a story finished and drops it from started', () => {
    saveStoryProgress(entry('1'), 0.5, 1);
    markStoryFinished('1', 2);
    expect(getStoryProgress('1')?.fraction).toBe(1);
    expect(startedStories()).toEqual([]);
  });

  it('limits started stories and survives corrupt storage', () => {
    for (let i = 1; i <= 5; i++) saveStoryProgress(entry(String(i)), 0.5, i);
    expect(startedStories(2).map((r) => r.id)).toEqual(['5', '4']);
    localStorage.setItem('lighthouse-story-progress', '{nope');
    expect(startedStories()).toEqual([]);
  });
});

describe('handoff merge', () => {
  const rec = (over: Record<string, unknown> = {}) => ({
    entry_id: '1', fraction: 0.5, paragraph: 9, device_id: 'other', device_name: 'your phone', updated_at: 5000, ...over,
  });

  beforeEach(() => localStorage.clear());

  it('ignores its own device and keeps only newer records', () => {
    expect(mergeRemote([], [rec({ device_id: 'me' })], 'me')).toEqual([]);
    const once = mergeRemote([], [rec()], 'me');
    expect(once[0].remote).toEqual({ deviceName: 'your phone', at: 5000, fraction: 0.5, paragraph: 9 });
    const older = mergeRemote(once, [rec({ fraction: 0.9, updated_at: 4000 })], 'me');
    expect(older[0].remote?.fraction).toBe(0.5);
    const newer = mergeRemote(once, [rec({ fraction: 0.9, updated_at: 6000 })], 'me');
    expect(newer[0].remote?.fraction).toBe(0.9);
  });

  it('keeps the local record and adds the remote beside it', () => {
    saveStoryProgress(entry('1'), 0.2, 1000, 3);
    const merged = mergeRemote([stored('1')], [rec()], 'me');
    expect(merged[0]).toMatchObject({ fraction: 0.2, paragraph: 3, title: 'Story 1', remote: { at: 5000 } });
  });

  it('saving keeps the remote and the paragraph', () => {
    applyRemoteProgress([rec()], 'me');
    saveStoryProgress(entry('1'), 0.3, 6000, 4);
    expect(getStoryProgress('1')).toMatchObject({ fraction: 0.3, paragraph: 4, remote: { at: 5000 } });
  });

  it('Continue takes the story from whichever device moved last', () => {
    applyRemoteProgress([rec()], 'me');
    expect(continueStories()).toMatchObject([{ id: '1', fraction: 0.5, elsewhere: 'your phone' }]);
    saveStoryProgress(entry('1'), 0.2, 9000);
    expect(continueStories()).toMatchObject([{ id: '1', fraction: 0.2 }]);
    expect(continueStories()[0].elsewhere).toBeUndefined();
    applyRemoteProgress([rec({ fraction: 0.97, updated_at: 12000 })], 'me');
    expect(continueStories()).toEqual([]);
  });
});
