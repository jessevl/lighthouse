import { describe, expect, it } from 'vitest';
import { displayChapter } from './chapter-label';

describe('displayChapter', () => {
  it('sets an all-capitals name in sentence case and keeps Roman numerals', () => {
    expect(displayChapter('CHAPTER X.')).toBe('Chapter X.');
    expect(displayChapter('CHAPTER XIV')).toBe('Chapter XIV');
    expect(displayChapter('THE PRIZE OF LOVE')).toBe('The prize of love');
  });
  it('leaves mixed case, numbers and empty names alone', () => {
    expect(displayChapter('Chapter I.')).toBe('Chapter I.');
    expect(displayChapter('A Scandal in Bohemia')).toBe('A Scandal in Bohemia');
    expect(displayChapter('42')).toBe('42');
    expect(displayChapter('')).toBe('');
  });
});
