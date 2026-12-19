import { describe, expect, it } from 'vitest';
import { dateLabel, editionName, mastheadLine, timeLabel } from './schedule';

describe('labels', () => {
  it('writes the time on a 24 hour clock', () => {
    expect(timeLabel(new Date(2026, 9, 26, 6, 0).getTime())).toBe('06:00');
    expect(timeLabel(new Date(2026, 9, 26, 18, 5).getTime())).toBe('18:05');
  });
  it('writes the date of a period', () => {
    expect(dateLabel('2026-10-26')).toBe('Monday 26 October');
    expect(dateLabel('2027-01-01')).toBe('Friday 1 January');
  });
  it('leaves an unreadable period alone', () => {
    expect(dateLabel('soon')).toBe('soon');
  });
  it('names the editions', () => {
    expect(editionName(undefined)).toBe('Today');
    expect(editionName('evening')).toBe('Evening');
    expect(editionName('weekend')).toBe('The Weekend');
    expect(mastheadLine('evening')).toBe('In this evening’s edition');
    expect(mastheadLine('weekend')).toBe('In the weekend edition');
    expect(mastheadLine(undefined)).toBe('In today’s edition');
  });
});
