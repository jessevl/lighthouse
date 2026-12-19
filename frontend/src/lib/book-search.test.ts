import { describe, expect, it } from 'vitest';
import { buildIndex, findMatches, normalizeQuery, plainSnippet, snippetAround } from './book-search';

describe('normalizeQuery', () => {
  it('collapses whitespace and refuses a single letter', () => {
    expect(normalizeQuery('  white   whale ')).toBe('white whale');
    expect(normalizeQuery(' a ')).toBe('');
    expect(normalizeQuery('')).toBe('');
  });
});

describe('buildIndex', () => {
  it('collapses whitespace and maps each character back to its node', () => {
    const idx = buildIndex(['Call me\n  ', 'Ishmael.']);
    expect(idx.text).toBe('Call me Ishmael.');
    // "I" of Ishmael is the first character of node 1.
    const at = idx.text.indexOf('I');
    expect([idx.chunk[at], idx.offset[at]]).toEqual([1, 0]);
    // The collapsed space after "me" points into node 0.
    expect(idx.chunk[idx.text.indexOf(' ', 5)]).toBe(0);
  });
  it('drops leading whitespace', () => {
    expect(buildIndex(['  \n x']).text).toBe('x');
  });
});

describe('findMatches', () => {
  it('finds every match, ignoring case', () => {
    expect(findMatches('The sea, the SEA and a seam', 'sea')).toEqual([4, 13, 23]);
  });
  it('does not overlap and respects the limit', () => {
    expect(findMatches('aaaa', 'aa')).toEqual([0, 2]);
    expect(findMatches('ab ab ab', 'ab', 2)).toEqual([0, 3]);
  });
  it('finds nothing for an empty query', () => {
    expect(findMatches('abc', '')).toEqual([]);
  });
});

describe('snippetAround', () => {
  const text = 'It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness';
  it('marks the match with context and ellipses at cut edges', () => {
    const start = text.indexOf('worst');
    const s = snippetAround(text, start, 5, 20);
    expect(s.match).toBe('worst');
    expect(s.before.startsWith('…')).toBe(true);
    expect(s.after.endsWith('…')).toBe(true);
    expect(s.before + s.match + s.after).toContain('worst of times');
  });
  it('has no ellipsis at the ends of the text', () => {
    const s = snippetAround('Short text here', 6, 4, 44);
    expect(s).toEqual({ before: 'Short ', match: 'text', after: ' here' });
  });
});

describe('plainSnippet', () => {
  it('cuts at a word', () => {
    expect(plainSnippet('one two three four', 0, 10)).toBe('one two…');
    expect(plainSnippet('short')).toBe('short');
  });
});
