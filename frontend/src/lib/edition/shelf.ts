/**
 * @file shelf.ts
 * @description The reader's own shelf on Today, pure: which highlight an edition may set on its Quote page (a book the reader is in, read in the last 30 days, between 2 % and 99.5 %; a highlight of 40 to 280 characters; the binding's seed picks), and the cover's "From your shelf" row, at most 3 tiles, computed live (the book you are reading, On air, On screen).
 * Used by: stores/edition (the bind), components/edition/useShelf, Cover.
 */
import { isTempId } from '@/lib/temp-id';
import type { Book, BookHighlight, BookProgress, Entry, QueueItem } from '@/types/api';
import type { ShelfQuote } from './types';

const DAY = 86_400_000;
/** A book is "in" when it was read within this many days. */
export const QUOTE_BOOK_DAYS = 30;
export const QUOTE_MIN = 40;
export const QUOTE_MAX = 280;
export const QUOTE_FROM = 0.02;
export const QUOTE_TO = 0.995;
/** After this many days the shelf stops nudging about a book. */
export const BOOK_DORMANT_DAYS = 60;
export const SHELF_MAX = 3;
/** A video counts as in progress between this many seconds and this fraction. */
export const VIDEO_MIN_SECONDS = 5;
export const VIDEO_MAX_FRACTION = 0.95;

const toMs = (iso: string | null | undefined): number => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : 0;
};

/** When the book was last read on this device or another: the later of the local opening and the saved position. */
export function lastReadAt(bookId: string, progress: Record<string, BookProgress>, activity: Record<string, string>): number {
  return Math.max(toMs(activity[bookId]), toMs(progress[bookId]?.updated_at));
}

/** The books a quote may come from: read in the last 30 days and neither barely begun nor finished. Most recently read first. */
export function quoteBooks(books: readonly Book[], progress: Record<string, BookProgress>, activity: Record<string, string>, now: number): Book[] {
  return books
    .filter((b) => {
      const pct = progress[b.id]?.percentage ?? 0;
      const at = lastReadAt(b.id, progress, activity);
      return pct >= QUOTE_FROM && pct < QUOTE_TO && at > 0 && now - at <= QUOTE_BOOK_DAYS * DAY;
    })
    .sort((a, b) => lastReadAt(b.id, progress, activity) - lastReadAt(a.id, progress, activity));
}

const clean = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The highlights worth setting large: 40 to 280 characters once whitespace is tidied. */
export function quotableHighlights(highlights: readonly BookHighlight[]): BookHighlight[] {
  return highlights.filter((h) => {
    const n = clean(h.text).length;
    return n >= QUOTE_MIN && n <= QUOTE_MAX;
  });
}

/** One highlight of `book`, chosen by `seed`, or null when none qualifies. */
export function pickHighlight(book: Book, highlights: readonly BookHighlight[], percentage: number, seed: number): ShelfQuote | null {
  const ok = quotableHighlights(highlights);
  if (ok.length === 0) return null;
  const h = ok[Math.abs(Math.floor(seed)) % ok.length];
  return { bookId: book.id, highlightId: h.id, text: clean(h.text), bookTitle: book.title, percentage };
}

/** The book `seed` points at among `books`, then the ones after it (a ring), so the seed decides where to start. */
export function ringFrom<T>(items: readonly T[], seed: number): T[] {
  if (items.length === 0) return [];
  const at = Math.abs(Math.floor(seed)) % items.length;
  return [...items.slice(at), ...items.slice(0, at)];
}

/** Whether the edition's Quote page should set the shelf quote: when no story has a quote, or when the seed is even. */
export function wantsShelfQuote(quote: ShelfQuote | undefined, storyHasQuote: boolean, seed: number): boolean {
  return !!quote && (!storyHasQuote || seed % 2 === 0);
}

/** "62% read". */
export const percentText = (fraction: number): string => `${Math.round(fraction * 100)}%`;

export interface ShelfTile {
  kind: 'book' | 'air' | 'screen';
  id: string;
  /** "Reading", "On air", "On screen". */
  label: string;
  /** The title. */
  text: string;
  /** "Ursula K. Le Guin · 42 %" (the book); "Show · 12 min left" (air, screen). */
  sub?: string;
  book?: Book;
  /** On air and On screen: the entry; on air also the Up next item to resume. */
  entry?: Entry;
  itemId?: string;
}

/** What is loaded in the player (or Up next's first item when idle), and where it is. */
export interface OnAirInput {
  item: QueueItem | null;
  entry: Entry | null;
  kind: string | null;
  position: number;
  duration: number;
}

export interface ShelfInput {
  books: readonly Book[];
  progress: Record<string, BookProgress>;
  activity: Record<string, string>;
  now: number;
  player?: OnAirInput | null;
  /** The video loaded in the video engine, with where it is. */
  video?: { entry: Entry | null; position: number; duration: number } | null;
  watchLater?: readonly QueueItem[];
  newVideos?: readonly Entry[];
}

const minLeft = (seconds: number): string => {
  const min = Math.max(1, Math.ceil(seconds / 60));
  return min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''} left` : `${min} min left`;
};
const subText = (name: string | undefined, left: number): string => [name, left > 0 ? minLeft(left) : ''].filter(Boolean).join(' · ');

/** On air: an episode in play, else the first episode in Up next (the player's idle state). A story read aloud is not an episode. */
export function onAirTile(input: Pick<ShelfInput, 'player'>): ShelfTile | null {
  const p = input.player;
  if (!p?.entry || !p.item || p.kind !== 'episode') return null;
  const total = p.duration || p.entry.duration || 0;
  const left = total > 0 ? Math.max(0, total - Math.max(0, p.position)) : 0;
  return { kind: 'air', id: `air:${p.entry.id}`, label: 'On air', text: p.entry.title, sub: subText(p.entry.feed?.title, left), entry: p.entry, itemId: !isTempId(p.item.id) ? p.item.id : undefined };
}

/** Seconds left of a video started past 5 s and under 95 %, else null. */
function videoLeft(entry: Entry): number | null {
  const secs = entry.progress?.seconds ?? 0;
  const total = entry.progress?.duration || entry.duration || 0;
  if (!(secs > VIDEO_MIN_SECONDS) || !(total > 0) || secs / total >= VIDEO_MAX_FRACTION) return null;
  return total - secs;
}

/** On screen: the video in the engine, else the most recently watched channel video in Watch later or New that is under way. */
export function onScreenTile(input: Pick<ShelfInput, 'video' | 'watchLater' | 'newVideos'>): ShelfTile | null {
  const v = input.video;
  if (v?.entry) {
    const total = v.duration || v.entry.duration || 0;
    if (!(total > 0) || v.position / total < VIDEO_MAX_FRACTION) {
      const left = total > 0 ? Math.max(0, total - v.position) : 0;
      return { kind: 'screen', id: `screen:${v.entry.id}`, label: 'On screen', text: v.entry.title, sub: subText(v.entry.feed?.title, left), entry: v.entry };
    }
  }
  const pool = [...(input.watchLater ?? []).map((i) => i.entry), ...(input.newVideos ?? [])].filter((e): e is Entry => !!e);
  let best: { e: Entry; at: number; left: number } | null = null;
  for (const e of pool) {
    const left = videoLeft(e);
    if (left == null) continue;
    const at = e.progress?.updated_at ?? 0;
    if (!best || at > best.at) best = { e, at, left };
  }
  if (!best) return null;
  return { kind: 'screen', id: `screen:${best.e.id}`, label: 'On screen', text: best.e.title, sub: subText(best.e.feed?.title, best.left), entry: best.e };
}

/** "42 %": the form of the reading tile, with the space the design sets. */
const readingPercent = (fraction: number): string => `${Math.round(fraction * 100)} %`;

/** The book you are reading: the started book read most recently, within 60 days, however recently. It is always first on the shelf, so a book read this morning is still there. */
export function readingBookTile(input: Pick<ShelfInput, 'books' | 'progress' | 'activity' | 'now'>): ShelfTile | null {
  let best: { book: Book; at: number } | null = null;
  for (const book of input.books) {
    const pct = input.progress[book.id]?.percentage ?? 0;
    const at = lastReadAt(book.id, input.progress, input.activity);
    if (!(pct > 0 && pct < QUOTE_TO) || at <= 0) continue;
    if (input.now - at > BOOK_DORMANT_DAYS * DAY) continue;
    if (!best || at > best.at) best = { book, at };
  }
  if (!best) return null;
  const sub = [best.book.author, readingPercent(input.progress[best.book.id].percentage)].filter(Boolean).join(' · ');
  return { kind: 'book', id: `book:${best.book.id}`, label: 'Reading', text: best.book.title, sub, book: best.book };
}

/** The cover's "From your shelf" tiles: the book you are reading first, then On air and On screen; none when there is nothing. */
export function shelfTiles(input: ShelfInput): ShelfTile[] {
  return [readingBookTile(input), onAirTile(input), onScreenTile(input)].filter((t): t is ShelfTile => !!t).slice(0, SHELF_MAX);
}
