/**
 * @file reading-pace.ts
 * @description The reader's pace and the time left, as pure rules: a page turn that took a plausible time becomes a words-per-minute
 * sample, samples blend into a steady pace kept on this device (a book changes nothing about how fast you read), and words left
 * become "8 min left in chapter · 4 h 10 min in book". Without a measured pace it is 250 words a minute.
 * Used by: components/books/EPUBReader (the progress line), components/books/EpubReaderChrome (Contents).
 */
import { formatDuration } from './format-duration';

export const DEFAULT_WPM = 250;
/** Words in one location of the book's page map (what epubjs's locations are generated at). */
export const WORDS_PER_LOCATION = 260;

const MIN_WPM = 80;
const MAX_WPM = 900;
const MIN_TURN_MS = 4_000;
const MAX_TURN_MS = 240_000;
/** How much of a new sample moves the pace: slow enough that one skim or one pause does not. */
const WEIGHT = 0.15;

/** The pace one page turn shows, or null when the turn tells nothing (a skip, a flick, a break). */
export function paceFromTurn(words: number, ms: number): number | null {
  if (!(words > 0) || ms < MIN_TURN_MS || ms > MAX_TURN_MS) return null;
  const wpm = (words / ms) * 60_000;
  return wpm >= MIN_WPM && wpm <= MAX_WPM ? wpm : null;
}

/** The pace after one more sample; the first sample is the pace. */
export function blendPace(current: number | null, sample: number): number {
  if (current == null || !(current > 0)) return Math.round(sample);
  return Math.round(current * (1 - WEIGHT) + sample * WEIGHT);
}

/** A stored pace, or the default when it is missing or out of reach. */
export function usablePace(stored: number | null | undefined): number {
  return stored != null && stored >= MIN_WPM && stored <= MAX_WPM ? stored : DEFAULT_WPM;
}

/** Whole minutes (rounded up) to read this many words. Nothing left is 0. */
export function minutesFor(words: number, wpm: number): number {
  if (!(words > 0)) return 0;
  return Math.ceil(words / usablePace(wpm));
}

/**
 * Locations left in the chapter: up to the next chapter's first page, or the book's end for the last. Null when the chapter's
 * pages are not known yet. `starts` are the chapters' first pages in order (null where unknown).
 */
export function locationsLeftInChapter(starts: ReadonlyArray<number | null>, index: number, currentPage: number, totalPages: number): number | null {
  if (index < 0 || currentPage <= 0 || totalPages <= 0) return null;
  let end = totalPages + 1;
  for (let i = index + 1; i < starts.length; i++) {
    const s = starts[i];
    if (s != null && s > currentPage) {
      end = s;
      break;
    }
  }
  return Math.max(0, end - currentPage - 1);
}

/** "8 min left in chapter · 4 h 10 min in book"; either half may be missing; nothing to say gives undefined. */
export function timeLeftLabel(chapterMinutes: number, bookMinutes: number): string | undefined {
  const parts: string[] = [];
  if (chapterMinutes > 0) parts.push(`${formatDuration(chapterMinutes)} left in chapter`);
  if (bookMinutes > 0) parts.push(chapterMinutes > 0 ? `${formatDuration(bookMinutes)} in book` : `${formatDuration(bookMinutes)} left`);
  return parts.length ? parts.join(' · ') : undefined;
}
