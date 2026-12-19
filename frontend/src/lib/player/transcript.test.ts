import { describe, expect, it } from 'vitest';
import { activeLine, hasTranscript, isTimed, matchLines } from './transcript';

const lines = [
  { t: 0, text: 'Welcome to the show' },
  { t: 4, text: 'Today: the café problem', speaker: 'Ana' },
  { t: 9.5, text: 'Back to Cafe stories' },
  { t: 20, text: 'Goodbye' },
];

describe('transcript rules', () => {
  it('shows the tab only for an episode with a link', () => {
    expect(hasTranscript(null)).toBe(false);
    expect(hasTranscript({ media_meta: {} })).toBe(false);
    expect(hasTranscript({ media_meta: { transcript_url: 'https://x.example/t.vtt' } })).toBe(true);
  });
  it('finds the line being spoken', () => {
    expect(activeLine(lines, 0)).toBe(0);
    expect(activeLine(lines, 3.9)).toBe(1); // within the 0.25 s lead
    expect(activeLine(lines, 12)).toBe(2);
    expect(activeLine(lines, 99)).toBe(3);
    expect(activeLine([{ t: 5, text: 'a' }], 1)).toBe(-1);
    expect(activeLine([{ t: -1, text: 'a' }], 10)).toBe(-1);
  });
  it('says whether lines can be followed', () => {
    expect(isTimed(lines)).toBe(true);
    expect(isTimed([{ t: -1, text: 'a' }])).toBe(false);
  });
  it('searches every word, ignoring case and accents, speakers included', () => {
    expect(matchLines(lines, 'cafe')).toEqual([1, 2]);
    expect(matchLines(lines, 'ANA problem')).toEqual([1]);
    expect(matchLines(lines, '  ')).toEqual([]);
    expect(matchLines(lines, 'nothing here')).toEqual([]);
  });
});
