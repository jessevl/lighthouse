/**
 * @file bookDesk.ts
 * @description What the reading desk shows: the open book at your progress, the year's case with one slot for each book of the goal (a book finished this year stands in its slot, in finish order), the pile of books you have not started, and whether you have read today. A goal beyond 24 keeps 24 slots and each stands for goal/24 books. Pure: the books come in, a plain model comes out, so the rules can be tested without a canvas.
 *
 * Used by: components/books/BooksView and components/pictures/scenes/bookDesk.
 */
import type { HueName } from '@frameer/lib/hues';
import type { Book, BookProgress } from '@/types/api';

/** The most slots the case holds. */
export const MAX_SLOTS = 24;
/** The case's slots when no goal is set: one a month. */
export const DEFAULT_SLOTS = 12;
/** The most books the want-to-read pile shows. */
export const MAX_WANT = 9;
/** A slot count up to this stands on one shelf; beyond it the case has two. */
export const ONE_SHELF_MAX = 12;

export interface BookDeskModel {
  cur: { title: string; author: string; hue: HueName; pct: number } | null;
  /** The hue of the book standing in each filled slot, in order; the rest of the slots are empty. */
  filled: readonly HueName[];
  slots: number;
  /** How many books of the goal one slot stands for (1 unless the goal is beyond 24). */
  perSlot: number;
  want: number;
  todayMinutes: number;
}

/** How many slots a goal gets, and how many books each stands for. */
export function slotsFor(goal: number): { slots: number; perSlot: number } {
  if (!(goal > 0)) return { slots: DEFAULT_SLOTS, perSlot: 1 };
  if (goal <= MAX_SLOTS) return { slots: Math.round(goal), perSlot: 1 };
  return { slots: MAX_SLOTS, perSlot: goal / MAX_SLOTS };
}

/** The slots a number of finished books fills, given the goal. */
export function filledSlots(finished: number, goal: number): number {
  const { slots, perSlot } = slotsFor(goal);
  return Math.min(slots, Math.ceil(finished / perSlot));
}

const toEpoch = (iso: string | null | undefined): number => {
  const t = iso ? new Date(iso).getTime() : 0;
  return Number.isFinite(t) ? t : 0;
};

export interface BookDeskInput {
  books: readonly Book[];
  progressCache: Record<string, BookProgress>;
  /** The book being read now (Continue reading), if any. */
  hero: Book | null;
  goal: number;
  todayMs: number;
  /** The hue a book without a cover wears (the same one everywhere). */
  hueOf: (title: string) => HueName;
  now?: Date;
}

export function bookDeskModel({ books, progressCache, hero, goal, todayMs, hueOf, now = new Date() }: BookDeskInput): BookDeskModel {
  const year = now.getFullYear();
  const finished: { hue: HueName; at: number }[] = [];
  let want = 0;
  for (const book of books) {
    const p = progressCache[book.id];
    const pct = p?.percentage ?? 0;
    if (pct <= 0) want += 1;
    else if (pct >= 1) {
      const at = toEpoch(p?.updated_at);
      if (at > 0 && new Date(at).getFullYear() === year) finished.push({ hue: hueOf(book.title), at });
    }
  }
  finished.sort((a, b) => a.at - b.at);
  const { slots, perSlot } = slotsFor(goal);
  const count = filledSlots(finished.length, goal);
  const filled = Array.from({ length: count }, (_, i): HueName => finished[Math.min(finished.length - 1, Math.floor(i * perSlot))]?.hue ?? 'gray');
  const pct = hero ? Math.min(Math.max(progressCache[hero.id]?.percentage ?? 0, 0), 1) * 100 : 0;
  return {
    cur: hero ? { title: hero.title, author: hero.author ?? '', hue: hueOf(hero.title), pct } : null,
    filled,
    slots,
    perSlot,
    want: Math.min(MAX_WANT, want),
    todayMinutes: Math.floor(Math.max(0, todayMs) / 60_000),
  };
}

/** What changed between two models that the desk shows as an event: a page turns when the progress rises, a new spine slides in when a book is finished, and a book drops on the pile when it grows. */
export function bookDeskEvents(prev: BookDeskModel, next: BookDeskModel): { turn: boolean; spine: boolean; pile: boolean } {
  return {
    turn: !!prev.cur && !!next.cur && prev.cur.title === next.cur.title && next.cur.pct > prev.cur.pct,
    spine: next.filled.length > prev.filled.length,
    pile: next.want > prev.want,
  };
}
