import { describe, expect, it } from 'vitest';
import { formatDuration } from './format-duration';

describe('formatDuration', () => {
  it('says minutes under an hour', () => {
    expect(formatDuration(1)).toBe('1 min');
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(59)).toBe('59 min');
  });

  it('says hours and the minutes beyond them', () => {
    expect(formatDuration(60)).toBe('1 h');
    expect(formatDuration(130)).toBe('2 h 10 min');
    expect(formatDuration(605)).toBe('10 h 5 min');
  });

  it('rounds fractions up and treats nothing as zero', () => {
    expect(formatDuration(0.2)).toBe('1 min');
    expect(formatDuration(59.5)).toBe('1 h');
    expect(formatDuration(0)).toBe('0 min');
    expect(formatDuration(-4)).toBe('0 min');
    expect(formatDuration(Number.NaN)).toBe('0 min');
  });
});
