/**
 * @file useLibraryBooks.ts
 * @description The books the stage shows, shared by the stage and the docked bar: the library (or, offline with nothing fetched, what is saved on this device), narrowed by the pane's status or author, the search and the sort, and to saved books in the On this device view and while offline.
 * Used by: BooksView, BooksBar.
 */
import { useMemo } from 'react';
import { useEffectiveOfflineState } from '@/hooks/useEffectiveOfflineState';
import { useBooksStore } from '@/stores/books';
import { useOfflineRegistry } from '@/stores/offline';
import { selectBooks } from './libraryModel';
import type { Book } from '@/types/api';

export interface LibraryBooks {
  /** Every book the person can open here. */
  all: Book[];
  /** `all` narrowed and sorted for the library and On this device views. */
  shown: Book[];
  offlineIds: ReadonlySet<string>;
  effectiveOffline: boolean;
}

export function useLibraryBooks(): LibraryBooks {
  const books = useBooksStore((s) => s.books);
  const progressCache = useBooksStore((s) => s.progressCache);
  const recentBookActivity = useBooksStore((s) => s.recentBookActivity);
  const view = useBooksStore((s) => s.view);
  const status = useBooksStore((s) => s.libraryStatus);
  const author = useBooksStore((s) => s.libraryAuthor);
  const series = useBooksStore((s) => s.librarySeries);
  const collectionId = useBooksStore((s) => s.libraryCollection);
  const collections = useBooksStore((s) => s.collections);
  const search = useBooksStore((s) => s.librarySearch);
  const sort = useBooksStore((s) => s.librarySort);
  const registry = useOfflineRegistry();
  const { effectiveOffline } = useEffectiveOfflineState();

  const offlineIds = useMemo(() => new Set(registry.filter((i) => i.type === 'book').map((i) => i.id)), [registry]);

  // Offline with nothing fetched: the saved books stand in for the library.
  const all = useMemo<Book[]>(() => {
    if (!effectiveOffline || books.length > 0) return books;
    return registry
      .filter((item) => item.type === 'book')
      .flatMap((item) => {
        const bookId = item.id;
        if (!bookId) return [];
        const timestamp = new Date(item.savedAt).toISOString();
        return [{
          id: bookId,
          user_id: '',
          title: item.title,
          author: item.author || '',
          publisher: '',
          language: '',
          description: '',
          cover_path: item.coverUrl || '',
          epub_path: item.cacheKey,
          file_size: item.sizeBytes,
          isbn: '',
          tags: [] as string[],
          metadata: { offlineOnly: 'true' },
          created_at: timestamp,
          updated_at: timestamp,
        } satisfies Book];
      });
  }, [books, effectiveOffline, registry]);

  const collectionIds = useMemo(
    () => (collectionId ? new Set(collections.find((c) => c.id === collectionId)?.book_ids ?? []) : null),
    [collectionId, collections],
  );

  const shown = useMemo(
    () =>
      selectBooks({
        books: all,
        progressCache,
        recentBookActivity,
        status,
        author,
        series,
        collectionIds,
        search,
        sort,
        offlineIds: view === 'device' || effectiveOffline ? offlineIds : null,
      }),
    [all, progressCache, recentBookActivity, status, author, series, collectionIds, search, sort, view, effectiveOffline, offlineIds],
  );

  return { all, shown, offlineIds, effectiveOffline };
}
