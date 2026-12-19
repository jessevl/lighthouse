/**
 * @file useHighlightCount.ts
 * @description How many highlights the Commonplace holds (books and stories), for the count on the Highlights row of the Books pane and of the Feeds pane. Loads the stories' half once.
 * Used by: BooksPaneRows, ReadingPane.
 */
import { useEffect } from 'react';
import { useArticleHighlightsStore } from '@/stores/articleHighlights';
import { useBooksStore } from '@/stores/books';

export function useHighlightCount(): number {
  const books = useBooksStore((s) => s.highlightsByBook);
  const stories = useArticleHighlightsStore((s) => s.all.length);
  useEffect(() => {
    if (!useArticleHighlightsStore.getState().allLoaded) void useArticleHighlightsStore.getState().fetchAll();
  }, []);
  return stories + Object.values(books).reduce((sum, list) => sum + list.length, 0);
}
