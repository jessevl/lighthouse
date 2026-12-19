/**
 * @file note.test.ts
 * @description The editor's note's paragraphs and its fit on the cover (lib/edition/note).
 */
import { describe, expect, it } from 'vitest';
import { noteFit, noteHeight, noteParagraphs, NOTE_CHROME } from './note';
import type { EditionAiLine } from './types';

const s = (text: string, para: number, ids = ['1']): EditionAiLine => ({ text, ids, para });
const long = 'Rail traffic between the two countries was halted after sabotage near the border crossing.';
const note = [s(long, 0), s(long, 0, ['2', '3']), s(long, 0), s(long, 1), s(long, 1)];

describe('editor note', () => {
  it('groups sentences into their paragraphs, in order', () => {
    expect(noteParagraphs(note).map((p) => p.length)).toEqual([3, 2]);
    expect(noteParagraphs([])).toEqual([]);
  });

  it('grows with the text and shrinks with a wider column', () => {
    const narrow = noteHeight(note, 280);
    const wide = noteHeight(note, 560);
    expect(narrow).toBeGreaterThan(wide);
    expect(wide).toBeGreaterThan(NOTE_CHROME);
    expect(noteHeight(note, 400, 1)).toBeLessThan(noteHeight(note, 400));
    expect(noteHeight([], 400)).toBe(0);
  });

  it('counts "Read on" after a shortened note', () => {
    const lead = note.slice(0, 3);
    expect(noteHeight(lead, 280, Infinity, true)).toBeGreaterThanOrEqual(noteHeight(lead, 280));
    // A paragraph that just fills its last line takes one more for the toggle.
    const fill = [s('x'.repeat(43 * 2 - 1 - 13), 0)];
    expect(noteHeight(fill, 280, Infinity, true)).toBe(noteHeight(fill, 280) + 20);
  });

  it('keeps the whole note, then the lead paragraph, then its first sentences, then nothing, as the room shrinks', () => {
    const all = noteHeight(note, 400);
    const first = noteHeight(note.slice(0, 3), 400, Infinity, true);
    const two = noteHeight(note.slice(0, 2), 400, Infinity, true);
    const one = noteHeight(note.slice(0, 1), 400, Infinity, true);
    expect(noteFit(note, 400, all + 60, 60)).toEqual({ sentences: 5, height: all });
    expect(noteFit(note, 400, all + 59, 60)).toEqual({ sentences: 3, height: first });
    expect(noteFit(note, 400, first + 59, 60)).toEqual({ sentences: 2, height: two });
    expect(noteFit(note, 400, one + 60, 60)).toEqual({ sentences: 1, height: one });
    expect(noteFit(note, 400, one + 59, 60)).toEqual({ sentences: 0, height: 0 });
    expect(noteFit([], 400, 1000, 60)).toEqual({ sentences: 0, height: 0 });
  });
});
