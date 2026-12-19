/**
 * @file useCommonplaceItems.ts
 * @description Every highlight of the library and of the stories as Commonplace items (lib/commonplace); loads the stories' half once.
 * Used by: CommonplaceView, BooksView.
 */
import { useEffect, useMemo } from 'react';
import { fromBookHighlight, fromStoryHighlight, type CommonplaceItem } from '@/lib/commonplace';
import { useArticleHighlightsStore } from '@/stores/articleHighlights';
import { useBooksStore } from '@/stores/books';
import type { Book } from '@/types/api';

export function useCommonplaceItems(books: readonly Book[]) {
  const highlightsByBook = useBooksStore((s) => s.highlightsByBook);
  const stories = useArticleHighlightsStore((s) => s.all);
  const loaded = useArticleHighlightsStore((s) => s.allLoaded);
  useEffect(() => {
    if (!useArticleHighlightsStore.getState().allLoaded) void useArticleHighlightsStore.getState().fetchAll();
  }, []);
  const items = useMemo(() => {
    const out: CommonplaceItem[] = [];
    for (const book of books) for (const h of highlightsByBook[book.id] ?? []) out.push(fromBookHighlight(book, h));
    for (const h of stories) out.push(fromStoryHighlight(h));
    return out;
  }, [books, highlightsByBook, stories]);
  return { items, loaded };
}

