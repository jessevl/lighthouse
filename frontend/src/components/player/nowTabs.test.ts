/** @file nowTabs.test.ts @description The tabs Now playing offers and the remembered pick. */
import { describe, expect, it } from 'vitest';
import { nowTabsFor, resolveNowTab } from './nowTabs';

describe('now playing tabs', () => {
  it('offers Notes always, Chapters and Transcript when present', () => {
    expect(nowTabsFor(false, false)).toEqual(['notes']);
    expect(nowTabsFor(true, false)).toEqual(['notes', 'chapters']);
    expect(nowTabsFor(true, true)).toEqual(['notes', 'chapters', 'transcript']);
    expect(nowTabsFor(false, true)).toEqual(['notes', 'transcript']);
  });
  it('keeps the remembered tab only if this episode has it', () => {
    expect(resolveNowTab('transcript', ['notes', 'transcript'])).toBe('transcript');
    expect(resolveNowTab('chapters', ['notes'])).toBe('notes');
    expect(resolveNowTab('bogus', ['notes', 'chapters'])).toBe('notes');
    expect(resolveNowTab(null, ['notes', 'chapters'])).toBe('notes');
  });
});
