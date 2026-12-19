/**
 * @file bookDesk.test.ts
 * @description The reading desk's model: finish order, how a big goal scales the slots, the want-to-read cap and the events that move the picture.
 */
import { describe, expect, it } from 'vitest';
import type { HueName } from '@frameer/lib/hues';
import type { Book, BookProgress } from '@/types/api';
import { bookDeskEvents, bookDeskModel, filledSlots, slotsFor, type BookDeskModel } from './bookDesk';

const NOW = new Date('2026-10-30T10:00:00Z');
const hues: HueName[] = ['red', 'blue', 'green', 'purple', 'orange'];
const hueOf = (t: string): HueName => hues[t.length % hues.length] ?? 'red';
const book = (id: string, title = `Book ${id}`): Book => ({ id, title, author: 'A. Writer' }) as Book;
const done = (day: string): BookProgress => ({ cfi: '', percentage: 1, chapter: '', updated_at: `${day}T08:00:00Z` });
const part = (pct: number): BookProgress => ({ cfi: '', percentage: pct, chapter: '', updated_at: '2026-10-29T08:00:00Z' });

describe('slotsFor', () => {
  it('gives one slot to each book of the goal, twelve without one, and at most 24', () => {
    expect(slotsFor(12)).toEqual({ slots: 12, perSlot: 1 });
    expect(slotsFor(0)).toEqual({ slots: 12, perSlot: 1 });
    expect(slotsFor(24)).toEqual({ slots: 24, perSlot: 1 });
    expect(slotsFor(48)).toEqual({ slots: 24, perSlot: 2 });
    expect(slotsFor(36).perSlot).toBe(1.5);
  });
  it('fills a slot for each books-per-slot finished, rounding up, never beyond the case', () => {
    expect(filledSlots(0, 12)).toBe(0);
    expect(filledSlots(3, 12)).toBe(3);
    expect(filledSlots(30, 12)).toBe(12);
    expect(filledSlots(3, 48)).toBe(2);
  });
});

describe('bookDeskModel', () => {
  const base = { goal: 12, todayMs: 0, hueOf, now: NOW };
  it("stands this year's finished books in finish order and leaves last year's out", () => {
    const books = [book('1', 'Aa'), book('2', 'Bbb'), book('3', 'Cccc'), book('4', 'Dd')];
    const progressCache = { 1: done('2026-09-01'), 2: done('2026-03-01'), 3: done('2025-12-30'), 4: part(0.4) };
    const m = bookDeskModel({ ...base, books, progressCache, hero: books[3] ?? null });
    expect(m.filled).toEqual([hueOf('Bbb'), hueOf('Aa')]);
    expect(m.cur).toMatchObject({ title: 'Dd', hue: hueOf('Dd'), pct: 40 });
  });
  it('counts the books not started for the pile, at most nine', () => {
    const books = Array.from({ length: 14 }, (_, i) => book(String(i + 1)));
    expect(bookDeskModel({ ...base, books, progressCache: {}, hero: null }).want).toBe(9);
    expect(bookDeskModel({ ...base, books: books.slice(0, 3), progressCache: { 1: part(0.2) }, hero: null }).want).toBe(2);
  });
  it('scales a big goal onto 24 slots', () => {
    const books = Array.from({ length: 10 }, (_, i) => book(String(i + 1)));
    const progressCache = Object.fromEntries(books.map((b, i) => [b.id, done(`2026-0${(i % 9) + 1}-10`)]));
    const m = bookDeskModel({ ...base, goal: 48, books, progressCache, hero: null });
    expect(m.slots).toBe(24);
    expect(m.perSlot).toBe(2);
    expect(m.filled).toHaveLength(5);
  });
  it('has no open book without a hero and reads whole minutes of today', () => {
    const m = bookDeskModel({ ...base, todayMs: 125_000, books: [], progressCache: {}, hero: null });
    expect(m.cur).toBeNull();
    expect(m.todayMinutes).toBe(2);
  });
});

describe('bookDeskEvents', () => {
  const m = (pct: number, filled: number, want = 2): BookDeskModel => ({
    cur: { title: 'T', author: '', hue: 'red', pct },
    filled: Array.from({ length: filled }, (): HueName => 'red'),
    slots: 12,
    perSlot: 1,
    want,
    todayMinutes: 0,
  });
  it('turns a page when the same book moves on', () => {
    expect(bookDeskEvents(m(10, 1), m(14, 1)).turn).toBe(true);
    expect(bookDeskEvents(m(14, 1), m(14, 1)).turn).toBe(false);
  });
  it('slides in a spine when the case gains a book and drops one on the pile when it grows', () => {
    expect(bookDeskEvents(m(10, 1), m(10, 2)).spine).toBe(true);
    expect(bookDeskEvents(m(10, 2), m(10, 2, 3)).pile).toBe(true);
  });
});
