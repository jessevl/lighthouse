import { describe, expect, it } from 'vitest';
import { colophonLine, colophonName, colophonTitle, minutesText } from './colophon';

describe('colophon words', () => {
  it('names the edition', () => {
    expect(colophonName(undefined)).toBe('Morning edition');
    expect(colophonName('morning')).toBe('Morning edition');
    expect(colophonName('evening')).toBe('Evening edition');
    expect(colophonName('weekend')).toBe('The Weekend');
  });
  it('writes the title line from the period', () => {
    expect(colophonTitle('2026-10-27', undefined)).toBe('Tuesday 27 October · Morning edition');
    expect(colophonTitle('2026-10-31', 'weekend')).toBe('Saturday 31 October · The Weekend');
  });
  it('writes minutes plainly', () => {
    expect(minutesText(48)).toBe('48 min');
    expect(minutesText(60)).toBe('1 h');
    expect(minutesText(65)).toBe('1 h 5 min');
  });
  it('writes the line under it', () => {
    expect(colophonLine({ stories: 41, feeds: 18, read: 12, minutes: 48, next: '17:00' })).toBe('41 stories from 18 feeds · you read 12 in 48 min · next edition at 17:00');
  });
  it('leaves out what it cannot say', () => {
    expect(colophonLine({ stories: 1, feeds: 1, read: 3, minutes: 0, next: null })).toBe('1 story from 1 feed · you read 3');
    expect(colophonLine({ stories: 5, feeds: 2, read: 0, minutes: 0, next: '06:00' })).toBe('5 stories from 2 feeds · you read none yet · next edition at 06:00');
  });
});
