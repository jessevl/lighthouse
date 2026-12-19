/**
 * useBooksHomeData
 * Derives the Reading-tab data (hero, secondary in-progress, recently added)
 * and reading stats from the persisted client state.
 *
 * Purely a memoized selector — no backend calls.
 */

import { useMemo, useState } from 'react';
import type { Book, BookProgress } from '@/types/api';
import { getBookPercentage } from './libraryFilters';

const DAY_MS = 24 * 60 * 60 * 1000;
const RECENTLY_ADDED_WINDOW_DAYS = 30;
const SHELF_LIMIT = 12;
const SECONDARY_IN_PROGRESS_LIMIT = 4;

interface UseBooksHomeDataArgs {
  books: Book[];
  progressCache: Record<string, BookProgress>;
  recentBookActivity: Record<string, string>;
  highlightsCount: number;
  yearlyBooksGoal: number;
}

export interface BooksHomeData {
  hero: Book | null;
  secondaryInProgress: Book[];
  recentlyAdded: Book[];
  stats: {
    finishedThisYear: number;
    totalBooks: number;
    highlightsCount: number;
    yearlyBooksGoal: number;
  };
}

function toEpoch(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

export function useBooksHomeData({
  books,
  progressCache,
  recentBookActivity,
  highlightsCount,
  yearlyBooksGoal,
}: UseBooksHomeDataArgs): BooksHomeData {
  // Read once on mount: the shelf window moves by days, and the memo below re-runs when the data changes.
  const [now] = useState(() => Date.now());
  return useMemo(() => {
    const getActivityTime = (book: Book) =>
      Math.max(
        toEpoch(recentBookActivity[book.id]),
        toEpoch(progressCache[book.id]?.updated_at)
      );

    const inProgress = books
      .filter((b) => {
        const pct = getBookPercentage(progressCache, b.id);
        return pct > 0 && pct < 1;
      })
      .sort((a, b) => getActivityTime(b) - getActivityTime(a));

    const hero = inProgress[0] ?? null;
    const secondaryInProgress = inProgress.slice(
      1,
      1 + SECONDARY_IN_PROGRESS_LIMIT
    );

    const recentlyAdded = books
      .filter(
        (b) =>
          now - new Date(b.created_at).getTime() <
          RECENTLY_ADDED_WINDOW_DAYS * DAY_MS
      )
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      )
      .slice(0, SHELF_LIMIT);

    const currentYear = new Date().getFullYear();
    const bookIds = new Set(books.map((b) => b.id));
    let finishedThisYear = 0;
    for (const [idStr, p] of Object.entries(progressCache)) {
      const id = idStr;
      if (!bookIds.has(id)) continue;
      if ((p.percentage ?? 0) < 1) continue;
      const t = toEpoch(p.updated_at);
      if (t === 0) continue;
      if (new Date(t).getFullYear() !== currentYear) continue;
      finishedThisYear += 1;
    }

    return {
      hero,
      secondaryInProgress,
      recentlyAdded,
      stats: {
        finishedThisYear,
        totalBooks: books.length,
        highlightsCount,
        yearlyBooksGoal,
      },
    };
  }, [books, progressCache, recentBookActivity, highlightsCount, yearlyBooksGoal, now]);
}
