/**
 * @file lookupCard.test.ts
 * @description The address Look up offers when Wiktionary has no entry.
 */
import { describe, expect, it } from 'vitest';
import { wiktionaryUrl } from './lookup';

describe('wiktionaryUrl', () => {
  it('escapes the word and joins a phrase with underscores', () => {
    expect(wiktionaryUrl('huis')).toBe('https://en.wiktionary.org/wiki/huis');
    expect(wiktionaryUrl('ice cream')).toBe('https://en.wiktionary.org/wiki/ice_cream');
    expect(wiktionaryUrl("l'été")).toContain('%C3%A9');
  });
});
