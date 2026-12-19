import { describe, expect, it } from 'vitest';
import { highlightTerms, htmlToText, snippetAround, splitHighlight, toFtsQuery, urlFromQuery } from './search-query';

describe('toFtsQuery', () => {
  it('quotes each word and prefix-matches the one being typed', () => {
    expect(toFtsQuery('solid state')).toBe('"solid" "state"*');
  });
  it('keeps a hyphenated word as one quoted string, with no prefix star', () => {
    expect(toFtsQuery('risc-v')).toBe('"risc-v"');
    expect(toFtsQuery('solid-state battery')).toBe('"solid-state" "battery"*');
  });
  it('quotes colons and operators so they cannot be syntax', () => {
    expect(toFtsQuery('title:rust')).toBe('"title:rust"');
    expect(toFtsQuery('cats AND dogs')).toBe('"cats" "AND" "dogs"*');
    expect(toFtsQuery('foo*')).toBe('"foo*"');
  });
  it('doubles inner double quotes', () => {
    expect(toFtsQuery('say "hi"')).toBe('"say" """hi"""');
  });
  it('stops prefix matching after a space and for one-letter words', () => {
    expect(toFtsQuery('solid state ')).toBe('"solid" "state"');
    expect(toFtsQuery('a')).toBe('"a"');
  });
  it('returns an empty query for blanks', () => {
    expect(toFtsQuery('   ')).toBe('');
    expect(toFtsQuery('')).toBe('');
  });
});

describe('highlighting', () => {
  it('lists words and their hyphen parts, longest first', () => {
    expect(highlightTerms('Solid-State battery')).toEqual(['solid-state', 'battery', 'solid', 'state']);
  });
  it('splits a text around matches in any case and joins back to the text', () => {
    const text = 'Toyota plant: Solid-State battery news';
    const pieces = splitHighlight(text, highlightTerms('solid-state battery'));
    expect(pieces.filter((p) => p.match).map((p) => p.text)).toEqual(['Solid-State', 'battery']);
    expect(pieces.map((p) => p.text).join('')).toBe(text);
  });
  it('does not treat regex characters as syntax', () => {
    expect(splitHighlight('a (b) c', ['(b)']).filter((p) => p.match)).toEqual([{ text: '(b)', match: true }]);
  });
  it('returns one plain piece with no terms', () => {
    expect(splitHighlight('hello', [])).toEqual([{ text: 'hello', match: false }]);
  });
});

describe('text helpers', () => {
  it('reduces HTML to text', () => {
    expect(htmlToText('<p>Fish &amp; <b>chips</b></p><script>x()</script>')).toBe('Fish & chips');
  });
  it('cuts a snippet around the first match', () => {
    const text = `${'word '.repeat(60)}needle ${'tail '.repeat(60)}`;
    const snippet = snippetAround(text, ['needle'], 80);
    expect(snippet).toContain('needle');
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.length).toBeLessThan(100);
  });
  it('reads a web address out of the query', () => {
    expect(urlFromQuery('www.example.com/feed')?.host).toBe('example.com');
    expect(urlFromQuery('example.org')?.host).toBe('example.org');
    expect(urlFromQuery('two words.com')).toBeNull();
    expect(urlFromQuery('v1.2')).toBeNull();
    expect(urlFromQuery('battery')).toBeNull();
  });
});
