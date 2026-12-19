/**
 * @file BooksView.tsx
 * @description The Books stage. The pane picks the view (stores/books.ts): Reading now (a top band with the reading desk's picture large at the right and, on the left, Continue reading, Also open and the counts as pills, then what was added lately; on a phone the picture comes first with the title on its faded foot), Library (the cover grid, narrowed by the pane's status or author), Highlights and On this device. A cover opens the reader wherever it sits (Continue, the thumbs beside it, Recently added, Highlights, the grid); the details live in the side panel behind the cover's ⓘ corner, the rest in the cover's ⋯ menu. Picking another view starts it at the top. On desktop the foot line says where you are, as in Listen and Watch: the view, how the books on show split into reading, finished and not started, and the sort. On phones and tablets, where there is no pane, a small bar sits at the top: Reading / Library and the search, then (in the library) the status segment and a row of Sort, Authors, Offline only and Highlights that scrolls sideways. Uploads (the bar's button, the empty state and drag and drop) and the EPUB reader overlay are as before.
 * Used by: routes/_app.tsx.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { askChoice, askConfirm } from './bookAsk';
import { sameFileBook, sameTitleBook } from '@/lib/book-duplicate';
import { BookAskHost } from './BookAsk';
import { LineIcon } from '@/icons/LineIcon';
import { useBooksStore, type BookStatusFilter } from '@/stores/books';
import { usePhoneHeader } from '@/components/shell/mobile/usePhoneHeader';
import { useBackGestureClose } from '@/hooks/useBackGestureClose';
import { EmptyState, EmptyButton } from '@/components/ui/EmptyState';
import { FootLine } from '@/components/ui/FootLine';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { BookGrid } from './BookGrid';
import { EPUBReader } from './EPUBReader';
import { BookHero } from './BookHero';
import { ReadingPills } from './ReadingPills';
import { ReadingDesk } from './ReadingDesk';
import { CommonplaceView } from '@/components/commonplace/CommonplaceView';
import { useCommonplaceItems } from '@/hooks/useCommonplaceItems';
import { openBookPanel } from './BookSidePanel';
import { LibraryAuthors, LibraryCollections, LibrarySearch, LibrarySeries, LibrarySort } from './BooksBar';
import { SelectionBar } from './SelectionBar';
import { BookSidePanel } from './BookSidePanel';
import { PhoneSheet } from '@/components/shell/mobile/PhoneSheet';
import type { Book } from '@/types/api';
import { useBooksHomeData } from './useBooksHomeData';
import { useLibraryBooks } from './useLibraryBooks';
import { SORT_LABELS } from './libraryFilters';
import { STATUS_ROWS, seriesCounts, statusCounts, topAuthors } from './libraryModel';
import './books.css';

export { BookHeaderActions } from './BooksBar';

const LIBRARY_PAGE_SIZE = 36;
const RECENT_SHELF = 6;

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

export function BooksView() {
  const isLoading = useBooksStore((s) => s.isLoading);
  const error = useBooksStore((s) => s.error);
  const selectedBook = useBooksStore((s) => s.selectedBook);
  const isReaderOpen = useBooksStore((s) => s.isReaderOpen);
  const progressCache = useBooksStore((s) => s.progressCache);
  const recentBookActivity = useBooksStore((s) => s.recentBookActivity);
  const highlightsByBook = useBooksStore((s) => s.highlightsByBook);
  const yearlyBooksGoal = useBooksStore((s) => s.yearlyBooksGoal);
  const view = useBooksStore((s) => s.view);
  const status = useBooksStore((s) => s.libraryStatus);
  const author = useBooksStore((s) => s.libraryAuthor);
  const series = useBooksStore((s) => s.librarySeries);
  const collectionId = useBooksStore((s) => s.libraryCollection);
  const collectionName = useBooksStore((s) => s.collections.find((c) => c.id === s.libraryCollection)?.name ?? null);
  const fetchCollections = useBooksStore((s) => s.fetchCollections);
  const search = useBooksStore((s) => s.librarySearch);
  const sort = useBooksStore((s) => s.librarySort);
  const fetchBooks = useBooksStore((s) => s.fetchBooks);
  const fetchAllHighlights = useBooksStore((s) => s.fetchAllHighlights);
  const uploadBook = useBooksStore((s) => s.uploadBook);
  const deleteBook = useBooksStore((s) => s.deleteBook);
  const openReader = useBooksStore((s) => s.openReader);
  const openReaderAtContents = useBooksStore((s) => s.openReaderAtContents);
  const closeReader = useBooksStore((s) => s.closeReader);
  const setYearlyBooksGoal = useBooksStore((s) => s.setYearlyBooksGoal);
  const setView = useBooksStore((s) => s.setBooksView);
  const setStatus = useBooksStore((s) => s.setLibraryStatus);
  const setSearch = useBooksStore((s) => s.setLibrarySearch);

  // Let an Android/iOS PWA back gesture close the EPUB reader and return to the overview instead of exiting the app.
  useBackGestureClose(isReaderOpen, closeReader);

  // The desktop shell has the pane and the side panel; phones and tablets keep a small segment and open the reader directly.
  const isMobile = useIsMobile();
  const withShell = !(isMobile);
  const hlView = view === 'highlights';
  // Phones and tablets have no side panel: a book's details open in a bottom sheet.
  const [sheetBook, setSheetBook] = useState<{ book: Book; editing: boolean } | null>(null);
  const showDetails = useMemo(
    () => (withShell ? openBookPanel : (book: Book, editing?: boolean) => setSheetBook({ book, editing: Boolean(editing) })),
    [withShell],
  );

  const { all: displayedBooks, shown, effectiveOffline } = useLibraryBooks();
  const [libraryPage, setLibraryPage] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);

  const highlightsCount = useMemo(() => Object.values(highlightsByBook).reduce((sum, list) => sum + list.length, 0), [highlightsByBook]);
  const commonplace = useCommonplaceItems(displayedBooks);
  const home = useBooksHomeData({ books: displayedBooks, progressCache, recentBookActivity, highlightsCount, yearlyBooksGoal });
  const secondaryProgressMap = useMemo(() => {
    const map: Record<string, (typeof progressCache)[number]> = {};
    home.secondaryInProgress.forEach((b) => {
      if (progressCache[b.id]) map[b.id] = progressCache[b.id];
    });
    return map;
  }, [home.secondaryInProgress, progressCache]);

  useEffect(() => {
    void fetchBooks();
    void fetchCollections();
  }, [fetchBooks, fetchCollections]);

  // Selecting books for a collection: which are marked; a different filter or view ends it.
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const toggleSelect = useCallback((book: { id: string }) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(book.id)) next.delete(book.id);
      else next.add(book.id);
      return next;
    });
  }, []);
  const endSelecting = useCallback(() => {
    setSelecting(false);
    setSelectedIds(new Set());
  }, []);

  // The pane's Highlights count and the stats tile need every book's highlights: load them once the library is here.
  const booksLoaded = displayedBooks.length > 0 && displayedBooks[0].user_id !== "";
  useEffect(() => {
    if (booksLoaded && navigator.onLine) void fetchAllHighlights();
  }, [booksLoaded, fetchAllHighlights]);

  // A different filter starts at the first page (adjusted during render rather than in an effect).
  const filterKey = JSON.stringify([view, status, author, series, collectionId, search]);
  const [seenFilterKey, setSeenFilterKey] = useState(filterKey);
  if (seenFilterKey !== filterKey) {
    setSeenFilterKey(filterKey);
    setLibraryPage(1);
    if (selecting) endSelecting();
  }

  // Another view starts at the top; the scroll of the one before does not carry over.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [view, status, author, series, collectionId]);

  const visible = useMemo(() => shown.slice(0, libraryPage * LIBRARY_PAGE_SIZE), [shown, libraryPage]);
  const remaining = shown.length - visible.length;
  const shownCounts = useMemo(() => statusCounts(shown, progressCache), [shown, progressCache]);

  const handleDelete = useCallback(
    async (book: { id: string; title: string }) => {
      if (!(await askConfirm(`Delete "${book.title}"?`, 'Delete'))) return;
      try {
        await deleteBook(book.id);
      } catch (err) {
        console.error('[books] Delete failed:', err);
      }
    },
    [deleteBook],
  );

  // Drag & drop upload
  const [isDragOver, setIsDragOver] = useState(false);
  const emptyUploadRef = useRef<HTMLInputElement>(null);
  const uploadFiles = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files) return;
      for (const file of Array.from(files)) {
        if (file.name.toLowerCase().endsWith('.epub')) {
          try {
            // The same file is asked about before it is sent; the same title and author once the server has read it.
            const owned = sameFileBook(useBooksStore.getState().books, file);
            if (owned) {
              const choice = await askChoice(`Already in your library: ${owned.title}`, 'Open it', 'Add a copy', true);
              if (choice === 'first') useBooksStore.getState().openReader(owned);
              if (choice !== 'second') continue;
            }
            const before = useBooksStore.getState().books;
            // The new copy stays out of the grid until the title is compared and, for a twin, answered.
            const added = await uploadBook(file, true);
            const twin = owned ? null : sameTitleBook(before, added);
            try {
              if (twin && (await askChoice(`Already in your library: ${twin.title}`, 'Open it', 'Keep both', true)) === 'first') {
                await deleteBook(added.id);
                useBooksStore.getState().openReader(twin);
              }
            } finally {
              useBooksStore.getState().releaseBook(added.id);
            }
          } catch {
            // the store reports the failure
          }
        }
      }
    },
    [uploadBook, deleteBook],
  );

  const authors = useMemo(() => topAuthors(displayedBooks), [displayedBooks]);
  const seriesRows = useMemo(() => seriesCounts(displayedBooks), [displayedBooks]);
  const stats = home.stats;
  const hasBooks = displayedBooks.length > 0;
  // The phone header's count line on Reading now: how many books are open and how the year's goal stands.
  const openBooks = home.secondaryInProgress.length + (home.hero ? 1 : 0);
  usePhoneHeader(
    { subtitle: [plural(openBooks, 'book', 'books') + ' open', stats.yearlyBooksGoal > 0 ? `${stats.finishedThisYear} of ${stats.yearlyBooksGoal} this year` : ''].filter(Boolean).join(' · ') },
    !withShell && view === 'reading' && hasBooks,
  );

  const readingNow = (
    <div className="bk-body" data-testid="reading-now">
      {hasBooks ? (
        <div className="bk-band">
          <ReadingDesk books={displayedBooks} progressCache={progressCache} hero={home.hero} goal={stats.yearlyBooksGoal} onRead={() => (home.hero ? openReader(home.hero) : setView('library'))} />
          <div className="bk-left">
            {home.hero ? (
              <BookHero
                book={home.hero}
                progress={progressCache[home.hero.id]}
                onContinue={openReader}
                onContents={openReaderAtContents}
                secondaryInProgress={home.secondaryInProgress}
                secondaryProgressMap={secondaryProgressMap}
                onOpenSecondary={openReader}
                onDetails={showDetails}
              />
            ) : (
              <section className="bk-hero" aria-label="Continue reading" data-testid="continue-card" data-alone="true">
                <div className="txt">
                  <span className="bk-kick kick">Continue reading</span>
                  <h2>Nothing open</h2>
                  <div className="sub">Pick a book from the library to start.</div>
                  <div className="bk-actions">
                    <button type="button" className="bk-cta" onClick={() => setView('library')}>
                      Open the library
                    </button>
                  </div>
                </div>
              </section>
            )}
            <ReadingPills
              yearlyGoal={stats.yearlyBooksGoal}
              finishedThisYear={stats.finishedThisYear}
              totalBooks={stats.totalBooks}
              highlightsCount={stats.highlightsCount}
              onSetGoal={setYearlyBooksGoal}
              onOpenLibrary={() => setView('library')}
              onOpenHighlights={() => setView('highlights')}
            />
          </div>
        </div>
      ) : null}
      {home.recentlyAdded.length > 0 ? (
        <section className="bk-section" aria-label="Recently added">
          <div className="bk-sechead">
            <span className="bk-kick">Recently added</span>
            <span className="grow" />
            <button type="button" className="bk-link" onClick={() => setView('library')}>
              Open the library
              <LineIcon name="chevright" inherit size={13} aria-hidden="true" />
            </button>
          </div>
          <BookGrid shelf books={home.recentlyAdded.slice(0, RECENT_SHELF)} progressCache={progressCache} onOpenBook={openReader} onShowDetails={showDetails} onDeleteBook={handleDelete} />
        </section>
      ) : null}
    </div>
  );

  const libraryTitle = author ?? series ?? collectionName ?? STATUS_ROWS.find((r) => r.id === status)?.label ?? (view === 'device' ? 'On this device' : 'Library');
  const library = (
    <div className="bk-body bk-library" data-testid="books-library">
      <div className="bk-sechead">
        <span className="bk-kick">{libraryTitle}</span>
        {status || author || series || collectionId ? (
          <span className="bk-chip">
            {plural(shown.length, 'book', 'books')}
            <button type="button" aria-label="Show the whole library" title="Show the whole library" onClick={() => setView('library')}>
              <LineIcon name="close" inherit size={11} aria-hidden="true" />
            </button>
          </span>
        ) : null}
        <span className="grow" />
        {shown.length > 0 && view !== 'device' ? (
          <button type="button" className="bk-link" aria-pressed={selecting} data-testid="books-select" onClick={() => (selecting ? endSelecting() : setSelecting(true))}>
            {selecting ? 'Done' : 'Select'}
          </button>
        ) : null}
      </div>
      {shown.length === 0 ? (
        <LibraryNoResults
          search={search.trim()}
          status={status}
          author={author}
          collection={collectionId !== null}
          onDevice={view === 'device' || effectiveOffline}
          onClear={() => setSearch('')}
          onWhole={() => setView('library')}
        />
      ) : (
        <>
          <BookGrid books={visible} progressCache={progressCache} onOpenBook={openReader} onShowDetails={showDetails} onDeleteBook={handleDelete} selecting={selecting} selected={selectedIds} onToggleSelect={toggleSelect} />
          {selecting ? <SelectionBar ids={[...selectedIds]} onDone={endSelecting} /> : null}
          {remaining > 0 ? (
            <div className="bk-more">
              <button type="button" className="lh-tool" onClick={() => setLibraryPage((p) => p + 1)}>
                <LineIcon name="chevdown" inherit size={14} aria-hidden="true" />
                Show {Math.min(LIBRARY_PAGE_SIZE, remaining)} more
              </button>
              <span className="bk-note">
                Showing {visible.length} of {shown.length}
              </span>
            </div>
          ) : null}
        </>
      )}
    </div>
  );

  let content: React.ReactNode;
  if (view === 'highlights') content = <CommonplaceView books={displayedBooks} />;
  else if (view === 'library' || view === 'device') content = library;
  else content = readingNow;

  // The foot line (desktop): where you are, how the books on show split, and the order.
  let foot: React.ReactNode = null;
  if (withShell && (hasBooks || view === 'highlights')) {
    if (view === 'highlights') {
      foot = <FootLine data-testid="books-foot" left={<b>Highlights</b>} middle={<span>{commonplace.items.length ? plural(commonplace.items.length, 'highlight', 'highlights') + ' from books and stories' : ''}</span>} />;
    } else if (view === 'reading') {
      const open = home.secondaryInProgress.length + (home.hero ? 1 : 0);
      foot = <FootLine data-testid="books-foot" left={<b>Reading now</b>} middle={<span>{`${plural(open, 'book', 'books')} open · ${plural(stats.finishedThisYear, 'book', 'books')} finished this year`}</span>} />;
    } else {
      const split = [
        shownCounts.reading ? `${shownCounts.reading} reading` : '',
        shownCounts.finished ? `${shownCounts.finished} finished` : '',
        shownCounts.unread ? `${shownCounts.unread} not started` : '',
      ].filter(Boolean);
      foot = <FootLine data-testid="books-foot" left={<b>{libraryTitle}</b>} middle={<span>{split.join(' · ')}</span>} right={shown.length > 1 ? <span>{series ? 'In series order' : `Sorted by ${SORT_LABELS[sort].toLowerCase()}`}</span> : undefined} />;
    }
  }

  return (
    <>
      <div
        className={`bk-stage content-below-header${withShell ? '' : ' bk-phone'}`}
        data-testid="books-view"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          void uploadFiles(e.dataTransfer.files);
        }}
      >
        {isDragOver ? (
          <div className="bk-drop" aria-hidden="true">
            <LineIcon name="upload" inherit size={36} />
            <p>Drop EPUB files to add them to the library</p>
          </div>
        ) : null}

        {!withShell && (hasBooks || hlView) ? (
          <div className="bk-phonebar">
            <div className="bk-phonerow">
              <div className="lh-seg" role="group" aria-label="Books views">
                <button type="button" className="lh-sb" aria-pressed={view === 'reading'} onClick={() => setView('reading')}>
                  Reading
                </button>
                <button type="button" className="lh-sb" aria-pressed={view !== 'reading' && !hlView} onClick={() => setView('library')}>
                  Library
                </button>
              </div>
              {view !== 'reading' && !hlView ? <LibrarySearch /> : null}
            </div>
            {view !== 'reading' && !hlView ? (
              <>
                <div className="bk-strip">
                  <div className="lh-seg" role="group" aria-label="Show">
                    <button type="button" className="lh-sb" aria-pressed={!status && !author && !series && !collectionId && view === 'library'} onClick={() => setView('library')}>
                      All
                    </button>
                    {STATUS_ROWS.map((row) => (
                      <button key={row.id} type="button" className="lh-sb" aria-pressed={status === row.id} onClick={() => setStatus(row.id)}>
                        {row.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="bk-strip bk-strip-wrap" role="group" aria-label="More filters">
                  <LibrarySort inSeries={!!series} />
                  <LibraryAuthors authors={authors} />
                  <LibrarySeries series={seriesRows} />
                  <LibraryCollections />
                  <button type="button" className="lh-tool bk-pill" aria-pressed={view === 'device'} onClick={() => setView(view === 'device' ? 'library' : 'device')}>
                    <LineIcon name="download" inherit size={15} aria-hidden="true" />
                    Offline only
                  </button>
                  <button type="button" className="lh-tool bk-pill" aria-pressed={hlView} onClick={() => setView(hlView ? 'library' : 'highlights')}>
                    <LineIcon name="highlight" inherit size={15} aria-hidden="true" />
                    Highlights
                  </button>
                </div>
              </>
            ) : null}
          </div>
        ) : null}

        <div className="bk-scroll" ref={scrollRef}>
          {hlView && !hasBooks ? (
            content
          ) : isLoading && !hasBooks ? (
            <div className="flex items-center justify-center h-64">
              <LineIcon name="spinner" inherit size={22} className="bk-spin bk-loading" aria-label="Loading the library" />
            </div>
          ) : !hasBooks ? (
            <div className="bk-empty bk-empty-full">
              {effectiveOffline ? (
                <EmptyState kind="offline" scene="tote" title="Offline, nothing saved" testId="empty-offline" className="w-full max-w-sm">
                  Save books ahead of time to read without a connection.
                </EmptyState>
              ) : (
                <EmptyState
                  kind="library"
                  scene="shelf"
                  title="Your library is empty"
                  testId="empty-library"
                  className="w-full max-w-sm"
                  actions={
                    <EmptyButton primary onClick={() => emptyUploadRef.current?.click()}>
                      Upload books
                    </EmptyButton>
                  }
                >
                  Drop EPUB files anywhere on this page, or pick them from your computer.
                </EmptyState>
              )}
              <input
                ref={emptyUploadRef}
                type="file"
                accept=".epub"
                multiple
                className="hidden"
                onChange={(e) => {
                  void uploadFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>
          ) : (
            content
          )}
          {error ? (
            <p className="bk-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        {foot}
      </div>

      {/* EPUB Reader overlay */}
      <PhoneSheet open={sheetBook !== null} onClose={() => setSheetBook(null)} label="Book details" tall>
        {sheetBook ? <BookSidePanel book={sheetBook.book} startEditing={sheetBook.editing} onClose={() => setSheetBook(null)} /> : null}
      </PhoneSheet>
      <BookAskHost />
      {isReaderOpen && selectedBook ? <EPUBReader book={selectedBook} onClose={closeReader} /> : null}
    </>
  );
}

/** What a status says when it has no books. */
const STATUS_EMPTY: Record<BookStatusFilter, { title: string; text: string }> = {
  unfinished: { title: 'Every book is finished', text: 'Upload another, or open one again from the whole library.' },
  unread: { title: 'Every book is started', text: 'Books you have not opened yet show here.' },
  reading: { title: 'Nothing in progress', text: 'Books you have started and not finished show here.' },
  finished: { title: 'Nothing finished yet', text: 'Books you read to the end show here.' },
};

function LibraryNoResults({ search, status, author, collection, onDevice, onClear, onWhole }: { search: string; status: BookStatusFilter | null; author: string | null; collection: boolean; onDevice: boolean; onClear: () => void; onWhole: () => void }) {
  if (search) {
    return (
      <div className="bk-empty">
        <EmptyState kind="search" scene="lens" title="No books match" testId="empty-books-filter" className="w-full max-w-sm" actions={<EmptyButton onClick={onClear}>Clear search</EmptyButton>}>
          {`Nothing in ${author ?? 'the library'} has “${search}” in its title or author.`}
        </EmptyState>
      </div>
    );
  }
  if (onDevice) {
    return (
      <div className="bk-empty">
        <EmptyState kind="offline" scene="reader" title="Nothing is saved on this device yet." testId="empty-books-filter" className="w-full max-w-sm">
          Pick Save on this device in a book’s menu to read it without a connection.
        </EmptyState>
      </div>
    );
  }
  const copy = collection ? { title: 'Nothing in this collection yet.', text: 'Add books with Select, or from a book’s menu.' } : status ? STATUS_EMPTY[status] : { title: 'No books here yet.', text: 'Upload EPUB files with the button at the top.' };
  return (
    <div className="bk-empty">
      <EmptyState kind="library" title={copy.title} testId="empty-books-filter" className="w-full max-w-sm" actions={status || author || collection ? <EmptyButton onClick={onWhole}>Show the whole library</EmptyButton> : undefined}>
        {copy.text}
      </EmptyState>
    </div>
  );
}
