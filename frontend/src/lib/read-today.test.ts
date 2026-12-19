import { beforeEach, describe, expect, it } from 'vitest';
import { addReadToday, formatClock, getLastReadAt, getReadToday, localDateKey, subtractReadToday } from './read-today';

describe('read-today', () => {
  beforeEach(() => localStorage.clear());

  it('starts at zero and counts up', () => {
    const t = new Date(2026, 5, 1, 9);
    expect(getReadToday(t)).toBe(0);
    expect(addReadToday(1, t)).toBe(1);
    expect(addReadToday(4, t)).toBe(5);
    expect(getReadToday(t)).toBe(5);
  });

  it('rolls over on a new local date', () => {
    addReadToday(3, new Date(2026, 5, 1, 23, 59));
    const next = new Date(2026, 5, 2, 0, 1);
    expect(getReadToday(next)).toBe(0);
    expect(addReadToday(1, next)).toBe(1);
  });

  it('ignores non-positive increments and corrupt storage', () => {
    const t = new Date(2026, 5, 1);
    expect(addReadToday(0, t)).toBe(0);
    localStorage.setItem('lighthouse-read-today', '{nope');
    expect(getReadToday(t)).toBe(0);
  });

  it('formats the local date', () => {
    expect(localDateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('last read time', () => {
  it('remembers when the last story was marked read, and forgets it with the day', () => {
    localStorage.clear();
    const at = new Date(2026, 9, 25, 18, 40);
    addReadToday(3, at);
    expect(getLastReadAt(at)).toBe(at.getTime());
    expect(formatClock(at.getTime())).toBe('18:40');
    expect(getLastReadAt(new Date(2026, 9, 26, 9, 0))).toBeNull();
    subtractReadToday(1, at);
    expect(getLastReadAt(at)).toBe(at.getTime());
  });
});
