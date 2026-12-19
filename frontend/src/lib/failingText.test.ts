import { describe, expect, it } from 'vitest';
import { failingText } from './feed-health';

describe('failingText', () => {
  it('names one failing feed and counts several in a folder', () => {
    expect(failingText(true)).toBe('Could not be fetched');
    expect(failingText(1)).toBe('Could not be fetched');
    expect(failingText(3)).toBe('3 feeds could not be fetched');
  });
});
