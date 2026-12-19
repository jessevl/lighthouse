/**
 * @file libraryFilters.ts
 * @description The library's sort primitives: the sort modes with their labels and the hints the Sort menu shows, and a book's percentage read. Kept in one module so the menu's choices and the logic that sorts never drift apart.
 * Used by: BooksBar (the Sort menu and the bar count), libraryModel, BooksPaneParts, useBooksHomeData, stores/books.
 */

import type { BookProgress } from '@/types/api';

export type LibrarySortMode =
  | 'recent-activity'
  | 'recent-added'
  | 'title'
  | 'author';

export const SORT_LABELS: Record<LibrarySortMode, string> = {
  'recent-activity': 'Recently read',
  'recent-added': 'Recently added',
  title: 'Title',
  author: 'Author',
};

/** The quieter second line of each choice in the Sort menu. */
export const SORT_HINTS: Record<LibrarySortMode, string> = {
  'recent-activity': 'The book you opened last comes first',
  'recent-added': 'Newest uploads first',
  title: 'A to Z, leaving out The and A',
  author: 'By surname, then title',
};

export function getBookPercentage(
  progressCache: Record<string, BookProgress>,
  bookId: string
): number {
  return progressCache[bookId]?.percentage ?? 0;
}
