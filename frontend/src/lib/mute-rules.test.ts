/**
 * @file mute-rules.test.ts
 * @description The pure helpers of mute rules: suggested words, regex check, messages.
 */
import { describe, expect, it } from 'vitest';
import { isBrokenRegex, muteMessage, ruleSummary, suggestWords } from './mute-rules';

describe('suggestWords', () => {
  it('drops filler, short words and repeats, keeping title order', () => {
    expect(suggestWords('Why the AI boom is the best Black Friday boom')).toEqual(['boom', 'best', 'Black', 'Friday']);
  });
  it('caps the list', () => {
    expect(suggestWords('alpha bravo charlie delta echo foxtrot golf', 3)).toEqual(['alpha', 'bravo', 'charlie']);
  });
});

describe('isBrokenRegex', () => {
  it('flags only a bad /regex/', () => {
    expect(isBrokenRegex('/([/')).toBe(true);
    expect(isBrokenRegex('/^ok/')).toBe(false);
    expect(isBrokenRegex('plain (word')).toBe(false);
  });
});

describe('messages', () => {
  it('says what happened', () => {
    expect(muteMessage({ pattern: 'ai', action: 'hide' }, 14)).toBe('Hid 14 stories');
    expect(muteMessage({ pattern: 'ai', action: 'read' }, 1)).toBe('Marked 1 story read');
    expect(muteMessage({ pattern: 'ai', action: 'hide' }, 0)).toContain('Nothing unread matched');
  });
  it('summarises a rule', () => {
    expect(ruleSummary({ id: '1', pattern: 'x', scope: 'all', scope_id: '', match: 'title', action: 'hide' })).toBe('Hides on title · All feeds');
  });
});
