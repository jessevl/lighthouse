import { beforeEach, describe, expect, it } from 'vitest';
import { KEYS } from './storage-keys';
import { addToDay, dayKeyBack, formatActive, formatCounts, loadWeek, pruneWeek, summariseWeek } from './reading-week';

const NOW = new Date(2026, 9, 25, 14, 0);

describe('reading week', () => {
  beforeEach(() => localStorage.clear());

  it('buckets by local day and sums the last seven ending today', () => {
    const data = {
      [dayKeyBack(NOW, 0)]: { ms: 60_000, stories: 2, chapters: 0, issues: 0 },
      [dayKeyBack(NOW, 6)]: { ms: 120_000, stories: 1, chapters: 3, issues: 1 },
      [dayKeyBack(NOW, 7)]: { ms: 999_000, stories: 9, chapters: 9, issues: 9 },
    };
    const week = summariseWeek(data, NOW);
    expect(week.bars).toHaveLength(7);
    expect(week.bars[6].isToday).toBe(true);
    expect(week.bars[0].ms).toBe(120_000);
    expect(week.totalMs).toBe(180_000);
    expect([week.stories, week.chapters, week.issues]).toEqual([3, 3, 1]);
    expect(week.bars[0].fraction).toBe(1);
    expect(week.bars[6].fraction).toBe(0.5);
  });

  it('shows empty bars, not invented ones, with no data', () => {
    const week = summariseWeek({}, NOW);
    expect(week.bars.every((b) => b.ms === 0 && b.fraction === 0)).toBe(true);
    expect(formatCounts(week)).toBe('Nothing read yet this week');
    expect(formatActive(week.totalMs)).toBe('0 m');
  });

  it('keeps 14 days and drops the rest', () => {
    const data = {
      [dayKeyBack(NOW, 13)]: { ms: 5, stories: 1, chapters: 0, issues: 0 },
      [dayKeyBack(NOW, 14)]: { ms: 5, stories: 1, chapters: 0, issues: 0 },
    };
    expect(Object.keys(pruneWeek(data, NOW))).toEqual([dayKeyBack(NOW, 13)]);
  });

  it('adds to today and persists', () => {
    addToDay({ ms: 15_000 }, NOW);
    addToDay({ ms: 15_000, stories: 1 }, NOW);
    const today = loadWeek(NOW)[dayKeyBack(NOW, 0)];
    expect(today).toEqual({ ms: 30_000, stories: 1, chapters: 0, issues: 0 });
    expect(localStorage.getItem(KEYS.readingWeek)).toContain('30000');
  });

  it('formats time and counts', () => {
    expect(formatActive(12_000_000)).toBe('3 h 20 m');
    expect(formatActive(59_000)).toBe('0 m');
    expect(formatCounts({ stories: 42, chapters: 3, issues: 1 })).toBe('42 stories · 3 chapters · 1 issue');
    expect(formatCounts({ stories: 1, chapters: 0, issues: 0 })).toBe('1 story');
  });

  it('survives unreadable storage', () => {
    localStorage.setItem(KEYS.readingWeek, '{nope');
    expect(loadWeek(NOW)).toEqual({});
  });
});
