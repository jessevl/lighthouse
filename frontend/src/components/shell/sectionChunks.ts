/**
 * @file sectionChunks.ts
 * @description The dynamic imports of the Books, Listen and Watch chunks, shared by the lazy views and the idle preload.
 * Used by: LazySections, usePreloadSections.
 */
export const load = {
  books: () => import('@/components/books/BooksView'),
  listen: () => import('@/components/listen/ListenView'),
  watch: () => import('@/components/watch/WatchView'),
};
