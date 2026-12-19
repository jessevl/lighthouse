/**
 * Books Store
 * Manages book library, EPUB reader state, reading progress, and highlights.
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from '@/api/client';
import type { Book, BookProgress, BookHighlight, BookBookmark } from '@/types/api';
import { isOfflineFailure, newKeepId, mergeWaiting, queueKeepAdd, queueKeepEdit, queueKeepRemove } from '@/lib/offline/keep-queue';
import { markApiSuccess } from './connectivity';
import { enqueue } from '@/lib/offline/sync-queue';
import { KEYS } from '@/lib/storage-keys';
import type { LibrarySortMode } from '@/components/books/libraryFilters';

interface BooksState {
  // Library
  books: Book[];
  total: number;
  isLoading: boolean;
  error: string | null;

  // Reader
  selectedBook: Book | null;
  isReaderOpen: boolean;
  currentCfi: string;
  currentPercentage: number;
  currentChapter: string;

  // Highlights: `highlights` belongs to `highlightsBookId` (the book open in the reader or its side panel);
  // `highlightsByBook` keeps every list loaded so far, for the Highlights view and the counts.
  highlights: BookHighlight[];
  highlightsBookId: string | null;
  highlightsByBook: Record<string, BookHighlight[]>;
  // Bookmarks of the book open in the reader (`bookmarksBookId`), shared with the server and so with every device.
  bookmarks: BookBookmark[];
  bookmarksBookId: string | null;

  // Progress cache
  progressCache: Record<string, BookProgress>;
  recentBookActivity: Record<string, string>;

  // User preferences
  yearlyBooksGoal: number;

  // What the Books section shows (the pane and the stage share it)
  view: BooksViewId;
  libraryStatus: BookStatusFilter | null;
  libraryAuthor: string | null;
  /** A series name or a collection id narrows the library to it (one filter at a time). */
  librarySeries: string | null;
  libraryCollection: string | null;
  /** The reader's collections with the ids of their books (stored on the server). */
  collections: import('@/types/api').BookCollection[];
  librarySearch: string;
  librarySort: LibrarySortMode;
  /** Whole-book reading time in minutes, learned once a book's locations exist; lets the library say "2 h 10 min left". */
  bookMinutes: Record<string, number>;
  contentsRequested: boolean;
  /** Books just uploaded that wait out of the library until the duplicate question is answered (never persisted). */
  heldBooks: Book[];

  // Actions
  fetchBooks: (search?: string) => Promise<void>;
  /** Adds a book from a file. With `hold`, the new copy waits in `heldBooks` and is in no view until `releaseBook` (a duplicate is being asked about). */
  uploadBook: (file: File, hold?: boolean) => Promise<Book>;
  /** Puts a held copy into the library. */
  releaseBook: (id: string) => void;
  deleteBook: (id: string) => Promise<void>;
  updateBook: (id: string, data: import('@/types/api').BookEdit) => Promise<Book>;
  openReader: (book: Book) => void;
  /** Opens the reader at a place (a highlight's CFI) instead of where the reader stopped. */
  openReaderAt: (book: Book, cfi: string) => void;
  /** The place the next open of `bookId` starts at, once (see openReaderAt). */
  consumeJump: (bookId: string) => string;
  jumpTo: { bookId: string; cfi: string } | null;
  closeReader: () => void;
  updateProgress: (bookId: string, cfi: string, percentage: number, chapter: string) => void;
  markFinished: (bookId: string) => Promise<void>;
  syncProgress: (bookId: string) => Promise<void>;
  loadProgress: (bookId: string) => Promise<BookProgress>;
  fetchHighlights: (bookId: string) => Promise<void>;
  addHighlight: (bookId: string, data: { cfi_range: string; text: string; note?: string; color?: string; chapter?: string }) => Promise<BookHighlight>;
  updateHighlight: (bookId: string, highlightId: string, data: { note?: string; color?: string; chapter?: string }) => Promise<void>;
  deleteHighlight: (bookId: string, highlightId: string) => Promise<void>;
  fetchBookmarks: (bookId: string) => Promise<void>;
  addBookmark: (bookId: string, data: { cfi: string; chapter?: string; snippet?: string }) => Promise<BookBookmark>;
  deleteBookmark: (bookId: string, bookmarkId: string) => Promise<void>;
  setYearlyBooksGoal: (n: number) => void;
  fetchAllHighlights: () => Promise<void>;
  setBooksView: (view: BooksViewId) => void;
  setLibraryStatus: (status: BookStatusFilter | null) => void;
  setLibraryAuthor: (author: string | null) => void;
  setLibrarySeries: (series: string | null) => void;
  setLibraryCollection: (id: string | null) => void;
  fetchCollections: () => Promise<void>;
  createCollection: (name: string) => Promise<import('@/types/api').BookCollection>;
  renameCollection: (id: string, name: string) => Promise<void>;
  deleteCollection: (id: string) => Promise<void>;
  /** Adds the books to a collection (a book already in it stays). */
  addToCollection: (id: string, bookIds: string[]) => Promise<void>;
  removeFromCollection: (id: string, bookId: string) => Promise<void>;
  setLibrarySearch: (search: string) => void;
  setLibrarySort: (sort: LibrarySortMode) => void;
  setBookMinutes: (bookId: string, minutes: number) => void;
  /** Opens the reader with its Contents card showing (the hero's Contents button). */
  openReaderAtContents: (book: Book) => void;
  /** The reader asks once, when its book is ready: true when Contents should open. */
  consumeContentsRequest: () => boolean;
}

/** The stage's views: the warm Reading now page, the library grid, every highlight, and what is saved on this device. */
export type BooksViewId = 'reading' | 'library' | 'highlights' | 'device';
/** 'unfinished' is every book not finished (not started included); the others are one status each. */
export type BookStatusFilter = 'unfinished' | 'unread' | 'reading' | 'finished';

function normalizeBookPercentage(percentage: number): number {
  if (!Number.isFinite(percentage)) return 0;

  const clamped = Math.min(Math.max(percentage, 0), 1);
  return clamped >= 0.995 ? 1 : clamped;
}

// Decide whether server-reported progress should replace what's cached
// locally. Timestamp comparison is unreliable here: the server timestamp is
// always written 1500ms+ after the client timestamp (sync debounce + network
// latency), so a stale server page can appear "newer" than a fresh local
// page. Instead we prefer whichever position is further ahead — the 2%
// threshold matches the remote sync hook and avoids noise from percentage
// rounding differences. Cross-device advancement beyond this gap is still
// caught here; live cross-device sync is handled separately by
// useRemoteProgressSync (which shows a confirmation toast).
function pickServerProgress(local: BookProgress | undefined, server: BookProgress): BookProgress | null {
  const localPct = local?.percentage ?? 0;
  const serverPct = server.percentage;
  const serverIsMateriallyAhead = serverPct - localPct > 0.02;
  const localHasNoPosition = !local?.cfi;
  return localHasNoPosition || serverIsMateriallyAhead ? server : null;
}

function removeHighlightLocally(set: (fn: (s: BooksState) => Partial<BooksState>) => void, bookId: string, highlightId: string) {
  const drop = (list: BookHighlight[]) => list.filter(h => h.id !== highlightId);
  set(state => ({
    highlights: state.highlightsBookId === bookId ? drop(state.highlights) : state.highlights,
    highlightsByBook: { ...state.highlightsByBook, [bookId]: drop(state.highlightsByBook[bookId] ?? []) },
  }));
}

export const useBooksStore = create<BooksState>()(
  persist(
    (set, get) => ({
      books: [],
      total: 0,
      isLoading: false,
      error: null,
      selectedBook: null,
      isReaderOpen: false,
      currentCfi: '',
      currentPercentage: 0,
      currentChapter: '',
      highlights: [],
      highlightsBookId: null,
      highlightsByBook: {},
      bookmarks: [],
      bookmarksBookId: null,
      progressCache: {},
      recentBookActivity: {},
      yearlyBooksGoal: 12,
      view: 'reading',
      libraryStatus: 'unfinished',
      libraryAuthor: null,
      librarySeries: null,
      libraryCollection: null,
      collections: [],
      librarySearch: '',
      librarySort: 'recent-activity',
      bookMinutes: {},
      contentsRequested: false,
      heldBooks: [],
      jumpTo: null,

      fetchBooks: async (search?: string) => {
        if (!navigator.onLine && get().books.length > 0) {
          return; // keep existing data
        }
        if (get().books.length === 0) {
          set({ isLoading: true, error: null });
        }
        try {
          const response = await api.getBooks({ search, limit: 200 });
          set(state => {
            const progressCache = { ...state.progressCache };
            for (const book of response.books) {
              if (!book.reading_progress) continue;
              const normalized = {
                ...book.reading_progress,
                percentage: normalizeBookPercentage(book.reading_progress.percentage),
              };
              const winner = pickServerProgress(progressCache[book.id], normalized);
              if (winner) progressCache[book.id] = winner;
            }
            return {
              books: response.books,
              total: response.total,
              isLoading: false,
              progressCache,
            };
          });
          markApiSuccess();
        } catch (err) {
          if (get().books.length > 0) {
            set({ isLoading: false });
            return;
          }
          set({ error: err instanceof Error ? err.message : String(err), isLoading: false });
        }
      },

      uploadBook: async (file: File, hold = false) => {
        const book = await api.uploadBook(file);
        set(state => hold
          ? { heldBooks: [...state.heldBooks, book] }
          : { books: [book, ...state.books], total: state.total + 1 });
        return book;
      },

      releaseBook: (id: string) => set(state => {
        const held = state.heldBooks.find(b => b.id === id);
        if (!held) return state;
        return { heldBooks: state.heldBooks.filter(b => b.id !== id), books: [held, ...state.books], total: state.total + 1 };
      }),

      deleteBook: async (id: string) => {
        await api.deleteBook(id);
        set(state => {
          const remainingProgress = { ...state.progressCache };
          delete remainingProgress[id];
          const remainingActivity = { ...state.recentBookActivity };
          delete remainingActivity[id];
          const remainingHighlights = { ...state.highlightsByBook };
          delete remainingHighlights[id];
          return {
            highlightsByBook: remainingHighlights,
            books: state.books.filter(b => b.id !== id),
            heldBooks: state.heldBooks.filter(b => b.id !== id),
            total: state.heldBooks.some(b => b.id === id) ? state.total : state.total - 1,
            selectedBook: state.selectedBook?.id === id ? null : state.selectedBook,
            isReaderOpen: state.selectedBook?.id === id ? false : state.isReaderOpen,
            progressCache: remainingProgress,
            recentBookActivity: remainingActivity,
          };
        });
      },

      updateBook: async (id: string, data: import('@/types/api').BookEdit) => {
        const book = await api.updateBook(id, data);
        set(state => ({
          // The edit's answer has no progress: keep the one the list carried.
          books: state.books.map(b => b.id === id ? { ...book, reading_progress: b.reading_progress } : b),
          selectedBook: state.selectedBook?.id === id ? { ...book, reading_progress: state.selectedBook.reading_progress } : state.selectedBook,
        }));
        return book;
      },

      openReaderAt: (book, cfi) => {
        get().openReader(book);
        set({ jumpTo: { bookId: book.id, cfi } });
      },
      consumeJump: (bookId) => {
        const jump = get().jumpTo;
        if (!jump || jump.bookId !== bookId) return '';
        set({ jumpTo: null });
        return jump.cfi;
      },

      openReader: (book: Book) => {
        const cached = get().progressCache[book.id];
        const openedAt = new Date().toISOString();
        set({
          selectedBook: book,
          isReaderOpen: true,
          // Another book's marks must not be painted onto this one while its own list loads.
          ...(get().highlightsBookId === book.id ? {} : { highlights: [], highlightsBookId: book.id }),
          ...(get().bookmarksBookId === book.id ? {} : { bookmarks: [], bookmarksBookId: book.id }),
          currentCfi: cached?.cfi || '',
          currentPercentage: cached?.percentage || 0,
          currentChapter: cached?.chapter || '',
          recentBookActivity: {
            ...get().recentBookActivity,
            [book.id]: openedAt,
          },
        });
        // Load progress from server
        get().loadProgress(book.id).catch(() => {});
        get().fetchHighlights(book.id).catch(() => {});
        get().fetchBookmarks(book.id).catch(() => {});
      },

      closeReader: () => {
        const { selectedBook } = get();
        if (selectedBook) {
          get().syncProgress(selectedBook.id).catch(() => {});
        }
        set({ isReaderOpen: false });
      },

      updateProgress: (bookId, cfi, percentage, chapter) => {
        const normalizedPercentage = normalizeBookPercentage(percentage);
        const updatedAt = new Date().toISOString();

        set(state => ({
          currentCfi: cfi,
          currentPercentage: normalizedPercentage,
          currentChapter: chapter,
          progressCache: {
            ...state.progressCache,
            [bookId]: {
              cfi,
              percentage: normalizedPercentage,
              chapter,
              updated_at: updatedAt,
            },
          },
          recentBookActivity: {
            ...state.recentBookActivity,
            [bookId]: updatedAt,
          },
        }));
      },

      markFinished: async (bookId: string) => {
        const existing = get().progressCache[bookId];
        const updatedAt = new Date().toISOString();

        set(state => ({
          currentCfi: state.selectedBook?.id === bookId ? (existing?.cfi || state.currentCfi) : state.currentCfi,
          currentPercentage: state.selectedBook?.id === bookId ? 1 : state.currentPercentage,
          currentChapter: state.selectedBook?.id === bookId ? (existing?.chapter || state.currentChapter) : state.currentChapter,
          progressCache: {
            ...state.progressCache,
            [bookId]: {
              cfi: existing?.cfi || '',
              percentage: 1,
              chapter: existing?.chapter || '',
              updated_at: updatedAt,
            },
          },
          recentBookActivity: {
            ...state.recentBookActivity,
            [bookId]: updatedAt,
          },
        }));

        await get().syncProgress(bookId);
      },

      syncProgress: async (bookId: string) => {
        const progress = get().progressCache[bookId];
        if (!progress) return;

        const normalizedPercentage = normalizeBookPercentage(progress.percentage);
        const payload = {
          cfi: progress.cfi,
          percentage: normalizedPercentage,
          chapter: progress.chapter,
        };

        if (!navigator.onLine) {
          enqueue({
            id: `book-progress-${bookId}`,
            type: 'book-progress',
            payload: { bookId, ...payload },
          });
          return;
        }

        try {
          await api.updateBookProgress(bookId, payload);
          markApiSuccess();
        } catch (err) {
          // Network failed — queue it
          enqueue({
            id: `book-progress-${bookId}`,
            type: 'book-progress',
            payload: { bookId, ...payload },
          });
          console.error('[books] Failed to sync progress:', err);
        }
      },

      loadProgress: async (bookId: string) => {
        try {
          const progress = await api.getBookProgress(bookId);
          const normalizedProgress = {
            ...progress,
            percentage: normalizeBookPercentage(progress.percentage),
          };

          if (normalizedProgress.cfi || normalizedProgress.percentage > 0 || normalizedProgress.chapter) {
            set(state => {
              const winner = pickServerProgress(state.progressCache[bookId], normalizedProgress);
              if (!winner) return {};

              const isBookActive = state.selectedBook?.id === bookId;
              return {
                currentCfi: isBookActive ? winner.cfi : state.currentCfi,
                currentPercentage: isBookActive ? winner.percentage : state.currentPercentage,
                currentChapter: isBookActive ? winner.chapter : state.currentChapter,
                progressCache: {
                  ...state.progressCache,
                  [bookId]: winner,
                },
              };
            });
          }
          return normalizedProgress;
        } catch {
          return { cfi: '', percentage: 0, chapter: '', updated_at: null };
        }
      },

      fetchHighlights: async (bookId: string) => {
        try {
          const fetched = await api.getBookHighlights(bookId);
          set(state => {
            const highlights = mergeWaiting(fetched, state.highlightsByBook[bookId] ?? []);
            return { highlights, highlightsBookId: bookId, highlightsByBook: { ...state.highlightsByBook, [bookId]: highlights } };
          });
        } catch {
          // Offline: what is drawn (and what waits to be sent) stays.
          set(state => ({ highlights: state.highlightsByBook[bookId] ?? [], highlightsBookId: bookId }));
        }
      },

      fetchAllHighlights: async () => {
        const ids = get().books.map(b => b.id);
        let next = 0;
        // A few at a time: a library of hundreds must not open hundreds of requests at once.
        const worker = async () => {
          while (next < ids.length) {
            const id = ids[next++];
            try {
              const list = await api.getBookHighlights(id);
              set(state => ({ highlightsByBook: { ...state.highlightsByBook, [id]: mergeWaiting(list, state.highlightsByBook[id] ?? []) } }));
            } catch {
              // a book whose highlights cannot load counts as none
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(4, ids.length) }, worker));
      },

      // Highlights and bookmarks are drawn at once and sent after; offline they wait in the sync queue (lib/offline/keep-queue).
      addHighlight: async (bookId, data) => {
        const highlight: BookHighlight = {
          id: newKeepId(), book_id: bookId, cfi_range: data.cfi_range, text: data.text, note: data.note ?? '',
          color: data.color ?? 'yellow', chapter: data.chapter ?? '', created_at: new Date().toISOString(),
        };
        set(state => ({
          highlights: state.highlightsBookId === bookId ? [highlight, ...state.highlights] : state.highlights,
          highlightsByBook: { ...state.highlightsByBook, [bookId]: [highlight, ...(state.highlightsByBook[bookId] ?? [])] },
        }));
        const body = { ...data, id: highlight.id, created_at: highlight.created_at };
        void api.createBookHighlight(bookId, body).catch((error: unknown) => {
          if (isOfflineFailure(error)) queueKeepAdd('book', bookId, highlight.id, body);
          else removeHighlightLocally(set, bookId, highlight.id);
        });
        return highlight;
      },

      updateHighlight: async (bookId, highlightId, data) => {
        const swap = (list: BookHighlight[]) => list.map(h => (h.id === highlightId ? { ...h, ...data } : h));
        set(state => ({
          highlights: state.highlightsBookId === bookId ? swap(state.highlights) : state.highlights,
          highlightsByBook: { ...state.highlightsByBook, [bookId]: swap(state.highlightsByBook[bookId] ?? []) },
        }));
        try {
          await api.updateBookHighlight(bookId, highlightId, data);
        } catch (error) {
          if (!isOfflineFailure(error)) throw error;
          queueKeepEdit('book', bookId, highlightId, data);
        }
      },

      deleteHighlight: async (bookId, highlightId) => {
        removeHighlightLocally(set, bookId, highlightId);
        try {
          await api.deleteBookHighlight(bookId, highlightId);
        } catch (error) {
          if (!isOfflineFailure(error)) throw error;
          queueKeepRemove('book', bookId, highlightId);
        }
      },

      fetchBookmarks: async (bookId: string) => {
        try {
          const bookmarks = await api.getBookBookmarks(bookId);
          set(state => ({ bookmarks: mergeWaiting(bookmarks, state.bookmarksBookId === bookId ? state.bookmarks : []), bookmarksBookId: bookId }));
        } catch {
          set(state => (state.bookmarksBookId === bookId ? {} : { bookmarks: [], bookmarksBookId: bookId }));
        }
      },

      addBookmark: async (bookId, data) => {
        const existing = get().bookmarksBookId === bookId ? get().bookmarks.find(b => b.cfi === data.cfi) : undefined;
        if (existing) return existing;
        const bookmark: BookBookmark = {
          id: newKeepId(), book_id: bookId, cfi: data.cfi, chapter: data.chapter ?? '', snippet: data.snippet ?? '', created_at: new Date().toISOString(),
        };
        set(state => ({ bookmarks: state.bookmarksBookId === bookId ? [bookmark, ...state.bookmarks] : state.bookmarks }));
        const body = { ...data, id: bookmark.id, created_at: bookmark.created_at };
        void api.createBookBookmark(bookId, body).catch((error: unknown) => {
          if (isOfflineFailure(error)) queueKeepAdd('bookmark', bookId, bookmark.id, body);
          else set(state => ({ bookmarks: state.bookmarks.filter(b => b.id !== bookmark.id) }));
        });
        return bookmark;
      },

      deleteBookmark: async (bookId, bookmarkId) => {
        set(state => ({ bookmarks: state.bookmarksBookId === bookId ? state.bookmarks.filter(b => b.id !== bookmarkId) : state.bookmarks }));
        try {
          await api.deleteBookBookmark(bookId, bookmarkId);
        } catch (error) {
          if (!isOfflineFailure(error)) throw error;
          queueKeepRemove('bookmark', bookId, bookmarkId);
        }
      },

      setYearlyBooksGoal: (n: number) => {
        const clamped = Math.max(0, Math.min(999, Math.floor(n)));
        set({ yearlyBooksGoal: clamped });
      },

      setBooksView: (view) => set({ view, libraryStatus: null, libraryAuthor: null, librarySeries: null, libraryCollection: null }),
      setLibraryStatus: (libraryStatus) => set({ view: 'library', libraryStatus, libraryAuthor: null, librarySeries: null, libraryCollection: null }),
      setLibraryAuthor: (libraryAuthor) => set({ view: 'library', libraryAuthor, libraryStatus: null, librarySeries: null, libraryCollection: null }),
      setLibrarySeries: (librarySeries) => set({ view: 'library', librarySeries, libraryStatus: null, libraryAuthor: null, libraryCollection: null }),
      setLibraryCollection: (libraryCollection) => set({ view: 'library', libraryCollection, libraryStatus: null, libraryAuthor: null, librarySeries: null }),
      fetchCollections: async () => {
        if (!navigator.onLine) return;
        try {
          set({ collections: await api.getBookCollections() });
        } catch (err) {
          console.error('[books] Failed to load collections:', err);
        }
      },
      createCollection: async (name) => {
        const created = await api.createBookCollection(name);
        set((state) => ({ collections: [...state.collections, created] }));
        return created;
      },
      renameCollection: async (id, name) => {
        await api.renameBookCollection(id, name);
        set((state) => ({ collections: state.collections.map((c) => (c.id === id ? { ...c, name: name.trim() } : c)) }));
      },
      deleteCollection: async (id) => {
        await api.deleteBookCollection(id);
        set((state) => ({
          collections: state.collections.filter((c) => c.id !== id),
          libraryCollection: state.libraryCollection === id ? null : state.libraryCollection,
        }));
      },
      addToCollection: async (id, bookIds) => {
        const have = new Set(get().collections.find((c) => c.id === id)?.book_ids ?? []);
        const fresh = bookIds.filter((b) => !have.has(b));
        // The shelf shows it at once; the server catches up (a failure rolls it back).
        set((state) => ({ collections: state.collections.map((c) => (c.id === id ? { ...c, book_ids: [...c.book_ids, ...fresh] } : c)) }));
        try {
          for (const bookId of fresh) await api.addBookToCollection(id, bookId);
        } catch (err) {
          await get().fetchCollections();
          throw err;
        }
      },
      removeFromCollection: async (id, bookId) => {
        set((state) => ({ collections: state.collections.map((c) => (c.id === id ? { ...c, book_ids: c.book_ids.filter((b) => b !== bookId) } : c)) }));
        try {
          await api.removeBookFromCollection(id, bookId);
        } catch (err) {
          await get().fetchCollections();
          throw err;
        }
      },
      setLibrarySearch: (librarySearch) => set({ librarySearch }),
      setLibrarySort: (librarySort) => set({ librarySort }),
      openReaderAtContents: (book) => {
        get().openReader(book);
        set({ contentsRequested: true });
      },
      consumeContentsRequest: () => {
        const requested = get().contentsRequested;
        if (requested) set({ contentsRequested: false });
        return requested;
      },
      setBookMinutes: (bookId, minutes) =>
        set(state => (state.bookMinutes[bookId] === minutes ? {} : { bookMinutes: { ...state.bookMinutes, [bookId]: minutes } })),
    }),
    {
      name: KEYS.books,
      partialize: (state) => ({
        books: state.books,
        total: state.total,
        progressCache: state.progressCache,
        recentBookActivity: state.recentBookActivity,
        yearlyBooksGoal: state.yearlyBooksGoal,
        bookMinutes: state.bookMinutes,
        collections: state.collections,
      }),
    }
  )
);
