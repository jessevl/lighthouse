/**
 * @file note.ts
 * @description The cover's editor's note as the page lays it out: its sentences grouped into paragraphs, and how tall
 * it is in a column of a given width, so the cover can shorten it (its lead paragraph, or that paragraph's first
 * sentences, with "Read on" after them) or leave it out before it squeezes the section rows. The height is an estimate
 * from the length of the text, its source pills and the toggle at the note's size (13 px sans, 1.45 line height); the
 * block clips, so an estimate a line short never overlaps anything.
 * Pure.
 * Used by: components/edition/EditionAi, components/edition/templates/Cover.
 */
import type { EditionAiLine } from './types';

/** The note's sentences by paragraph, in reading order; empty paragraphs are dropped. */
export function noteParagraphs(lines: EditionAiLine[]): EditionAiLine[][] {
  const out: EditionAiLine[][] = [];
  let at = -1;
  for (const line of lines) {
    if (out.length === 0 || line.para !== at) {
      out.push([]);
      at = line.para;
    }
    out[out.length - 1].push(line);
  }
  return out;
}

/** The note's block around its text: the label row (24 px and 4 below), its padding (10 and 12) and the 8 px under it. */
export const NOTE_CHROME = 58;
/** The gap between paragraphs. */
export const NOTE_PARA_GAP = 8;
/** A line of the 13 px text at 1.45; a line with a source pill is a little taller. */
const LINE_H = 20;
/** The average advance of a character of the 13 px sans. */
const CHAR_W = 6.4;
/** A source pill: its name (at most about 12 characters) and padding, in characters of the text. */
const PILL_CHARS = 13;
/** "Read on" and its chevron after a shortened note's last sentence, in characters of the text. */
const TOGGLE_CHARS = 11;

/** How tall a paragraph is in a column of `widthPx` (its text, the pills after each sentence and `extra` characters). */
function paragraphHeight(para: EditionAiLine[], widthPx: number, extra = 0): number {
  const chars = para.reduce((n, l) => n + l.text.length + 1 + l.ids.length * PILL_CHARS, extra);
  const perLine = Math.max(20, Math.floor(widthPx / CHAR_W));
  return Math.ceil(chars / perLine) * LINE_H;
}

/**
 * How tall the note is with its first `paragraphs` paragraphs, in a column of `widthPx` (the block's inner width);
 * `toggle` counts "Read on" after the last one.
 */
export function noteHeight(lines: EditionAiLine[], widthPx: number, paragraphs = Infinity, toggle = false): number {
  const paras = noteParagraphs(lines).slice(0, paragraphs);
  if (paras.length === 0) return 0;
  const text = paras.reduce((h, p, i) => h + paragraphHeight(p, widthPx, toggle && i === paras.length - 1 ? TOGGLE_CHARS : 0), 0);
  return NOTE_CHROME + text + (paras.length - 1) * NOTE_PARA_GAP;
}

/**
 * How much of the note the cover's block shows, keeping at least `keep` px of `room` for the section rows: the whole
 * note, else its lead paragraph, else as many of that paragraph's first sentences as fit (whole sentences with their
 * pills, never a sentence cut off), with "Read on" after a shortened note, else none. Returns how many sentences, from
 * the first, and the height they take.
 */
export function noteFit(lines: EditionAiLine[], widthPx: number, room: number, keep: number): { sentences: number; height: number } {
  const paras = noteParagraphs(lines);
  if (paras.length === 0) return { sentences: 0, height: 0 };
  const counts = [lines.length];
  for (let n = paras[0].length; n >= 1; n -= 1) if (n < lines.length) counts.push(n);
  for (const n of counts) {
    const h = noteHeight(lines.slice(0, n), widthPx, Infinity, n < lines.length);
    if (room - h >= keep) return { sentences: n, height: h };
  }
  return { sentences: 0, height: 0 };
}
