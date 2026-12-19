/**
 * @file BooksBar.tsx
 * @description What the Books section puts in the docked bar: a quiet note on what the stage shows ("3 books open", "84 books"), search and the Sort pill while the library is showing, and the Upload EPUB pill. Sort, and the phone's Authors pill, open the app's menu (components/ui/Menu) with the current choice ticked, like Watch's and Listen's bar menus. On phones and tablets, where the docked bar does not exist yet, the same upload is the glass icon in the header. `BookHeaderActions` is what the route passes for both.
 * Used by: routes/_app.tsx (through BooksView), DockedBar (as its actions slot), BooksView (the phone's search, Sort and Authors).
 */
/* eslint-disable react-refresh/only-export-components -- the bar exports the upload hook it shares with the view; hot reload falls back to a full reload */
import { useCallback, useRef, useState } from 'react';
import { askName } from './bookAsk';
import { LineIcon, type LineName } from '@/icons/LineIcon';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { cn } from '@/lib/utils';
import { useBooksStore } from '@/stores/books';
import { getBookPercentage, SORT_HINTS, SORT_LABELS, type LibrarySortMode } from './libraryFilters';
import type { AuthorCount, SeriesCount } from './libraryModel';
import { useLibraryBooks } from './useLibraryBooks';
import './books.css';

export function useBookUpload() {
  const uploadBook = useBooksStore((s) => s.uploadBook);
  const [isUploading, setIsUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const upload = useCallback(async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsUploading(true);
    try {
      for (const file of Array.from(files)) {
        if (file.name.toLowerCase().endsWith('.epub')) await uploadBook(file);
      }
    } catch {
      // the store reports the failure
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }, [uploadBook]);

  return { isUploading, inputRef, upload };
}

export function LibrarySearch() {
  const search = useBooksStore((s) => s.librarySearch);
  const setSearch = useBooksStore((s) => s.setLibrarySearch);
  return (
    <div className="bk-search">
      <LineIcon name="search" inherit size={15} aria-hidden="true" />
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title or author" aria-label="Search the library" />
      {search ? (
        <button type="button" className="clear" aria-label="Clear search" onClick={() => setSearch('')}>
          <LineIcon name="close" inherit size={13} />
        </button>
      ) : null}
    </div>
  );
}

/** A pill that opens the app's menu under itself (the Sort and Authors buttons); the menu's rows are `nodes`. */
function MenuPill({ label, ariaLabel, icon, nodes, menuLabel, testId, active }: { label: string; ariaLabel: string; icon?: LineName; nodes: MenuNode[]; menuLabel: string; testId: string; active?: boolean }) {
  const [buttonEl, setButtonEl] = useState<HTMLButtonElement | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        ref={setButtonEl}
        type="button"
        className="lh-tool bk-pill"
        aria-label={ariaLabel}
        title={menuLabel}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        data-active={active ? 'true' : undefined}
        data-testid={testId}
        onClick={() => {
          if (at) {
            setAt(null);
            return;
          }
          const rect = buttonEl?.getBoundingClientRect();
          if (rect) setAt({ x: rect.left, y: rect.bottom + 6 });
        }}
      >
        {icon ? <LineIcon name={icon} inherit size={16} aria-hidden="true" /> : null}
        <span className="bk-pill-label">{label}</span>
        <LineIcon name="chevdown" inherit size={13} className="bk-pill-chev" aria-hidden="true" />
      </button>
      {at ? <Menu nodes={nodes} ariaLabel={menuLabel} x={at.x} y={at.y} restoreFocus={buttonEl} toggleAnchor={buttonEl} onClose={() => setAt(null)} /> : null}
    </>
  );
}

const SORT_ICONS: Record<LibrarySortMode, LineName> = { 'recent-activity': 'recent', 'recent-added': 'upload', title: 'text', author: 'account' };

/** The library's Sort pill: the app's menu with the four orders, the current one ticked. */
export function LibrarySort({ inSeries: inSeriesProp }: { inSeries?: boolean }) {
  // The docked bar renders this without a prop: read the series filter here so both copies agree.
  const seriesFilter = useBooksStore((s) => s.librarySeries);
  const inSeries = inSeriesProp ?? !!seriesFilter;
  const sort = useBooksStore((s) => s.librarySort);
  const setSort = useBooksStore((s) => s.setLibrarySort);
  // A series reads in its own order, the only one it has: the menu says so instead of offering sorts that would do nothing.
  const nodes: MenuNode[] = inSeries
    ? [
        { type: 'label', label: 'Sort by' },
        { type: 'item', id: 'sort-series', label: 'Series order', hint: 'Book 1 first, by the number in the series', icon: <LineIcon name="books" size={16} />, checked: true, onSelect: () => undefined },
      ]
    : [
        { type: 'label', label: 'Sort by' },
        ...(Object.keys(SORT_LABELS) as LibrarySortMode[]).map(
          (key): MenuNode => ({ type: 'item', id: `sort-${key}`, label: SORT_LABELS[key], hint: SORT_HINTS[key], icon: <LineIcon name={SORT_ICONS[key]} size={16} />, checked: sort === key, onSelect: () => setSort(key) }),
        ),
      ];
  // A series always reads in its own order, whatever the sort says.
  const label = inSeries ? 'Series order' : SORT_LABELS[sort];
  return <MenuPill label={label} ariaLabel={`Sort: ${label}`} icon="sort" nodes={nodes} menuLabel="Sort books" testId="books-sort" />;
}

/** The phone's Authors pill (the pane's Authors rows on desktop): every author with two or more books, and All authors. */
export function LibraryAuthors({ authors }: { authors: AuthorCount[] }) {
  const author = useBooksStore((s) => s.libraryAuthor);
  const setAuthor = useBooksStore((s) => s.setLibraryAuthor);
  const setView = useBooksStore((s) => s.setBooksView);
  if (authors.length === 0) return null;
  const nodes: MenuNode[] = [
    { type: 'item', id: 'author-all', label: 'All authors', checked: author === null, onSelect: () => setView('library') },
    { type: 'sep' },
    ...authors.map((a): MenuNode => ({ type: 'item', id: `author-${a.author}`, label: a.author, shortcut: String(a.count), checked: author === a.author, onSelect: () => setAuthor(a.author) })),
  ];
  return <MenuPill label={author ?? 'Authors'} ariaLabel={author ? `Authors: ${author}` : 'Authors'} nodes={nodes} menuLabel="Authors" testId="books-authors" active={author !== null} />;
}

/** The phone's Series pill (the pane's Series rows on desktop): every series with its book count, and All series. */
export function LibrarySeries({ series }: { series: SeriesCount[] }) {
  const current = useBooksStore((s) => s.librarySeries);
  const setSeries = useBooksStore((s) => s.setLibrarySeries);
  const setView = useBooksStore((s) => s.setBooksView);
  if (series.length === 0) return null;
  const nodes: MenuNode[] = [
    { type: 'item', id: 'series-all', label: 'All series', checked: current === null, onSelect: () => setView('library') },
    { type: 'sep' },
    ...series.map((row): MenuNode => ({ type: 'item', id: `series-${row.series}`, label: row.series, shortcut: String(row.count), checked: current === row.series, onSelect: () => setSeries(row.series) })),
  ];
  return <MenuPill label={current ?? 'Series'} ariaLabel={current ? `Series: ${current}` : 'Series'} nodes={nodes} menuLabel="Series" testId="books-series" active={current !== null} />;
}

/** The phone's Collections pill (the pane's Collections rows on desktop): the collections, New collection, and All books. */
export function LibraryCollections() {
  const collections = useBooksStore((s) => s.collections);
  const current = useBooksStore((s) => s.libraryCollection);
  const setCollection = useBooksStore((s) => s.setLibraryCollection);
  const createCollection = useBooksStore((s) => s.createCollection);
  const setView = useBooksStore((s) => s.setBooksView);
  const name = collections.find((c) => c.id === current)?.name;
  const nodes: MenuNode[] = [
    { type: 'item', id: 'collection-all', label: 'All books', checked: current === null, onSelect: () => setView('library') },
    ...(collections.length ? [{ type: 'sep' } satisfies MenuNode] : []),
    ...collections.map((c): MenuNode => ({ type: 'item', id: `collection-${c.id}`, label: c.name, shortcut: String(c.book_ids.length), checked: current === c.id, onSelect: () => setCollection(c.id) })),
    { type: 'sep' },
    {
      type: 'item', id: 'collection-new', label: 'New collection…', icon: <LineIcon name="plus" size={16} />,
      onSelect: () => {
        void askName('Name of the new collection').then((value) => (value ? createCollection(value).then((c) => setCollection(c.id)) : undefined)).catch(() => {});
      },
    },
  ];
  return <MenuPill label={name ?? 'Collections'} ariaLabel={name ? `Collection: ${name}` : 'Collections'} nodes={nodes} menuLabel="Collections" testId="books-collections" active={current !== null} />;
}

/** The Books count in the docked bar, what the stage shows in a quiet line: "3 books open", "84 books", "12 of 84 books", "2 on this device". */
export function BooksBarCount() {
  const view = useBooksStore((s) => s.view);
  const progressCache = useBooksStore((s) => s.progressCache);
  const { all, shown } = useLibraryBooks();
  const open = all.filter((b) => {
    const pct = getBookPercentage(progressCache, b.id);
    return pct > 0 && pct < 1;
  }).length;
  if (all.length === 0) return null;
  let text: string;
  if (view === 'reading') text = `${open} ${open === 1 ? 'book' : 'books'} open`;
  else if (view === 'highlights') text = 'From books and stories';
  else if (view === 'device') text = shown.length === 0 ? 'Nothing saved yet' : `${shown.length} on this device`;
  else text = shown.length === all.length ? `${all.length} ${all.length === 1 ? 'book' : 'books'}` : `${shown.length} of ${all.length} books`;
  return (
    <span className="bk-bar-note" data-testid="books-bar-note">
      {text}
    </span>
  );
}

export function BookHeaderActions() {
  const isMobile = useIsMobile();
  const view = useBooksStore((s) => s.view);
  const { isUploading, inputRef, upload } = useBookUpload();

  const input = <input ref={inputRef} type="file" accept=".epub" multiple className="hidden" onChange={(e) => void upload(e.target.files)} />;

  if (isMobile) {
    return (
      <>
        <div className="glass-panel-nav flex items-center gap-0.5 px-1.5 py-1">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={isUploading}
            className={cn('flex items-center justify-center w-8 h-8 rounded-full transition-all', 'text-[var(--color-text-secondary)] hover:bg-white/10 dark:hover:bg-white/10', isUploading && 'animate-spin')}
            title="Upload EPUB"
            aria-label="Upload EPUB"
          >
            {isUploading ? <LineIcon name="spinner" inherit className="w-[18px] h-[18px] animate-spin" /> : <LineIcon name="upload" inherit className="w-[18px] h-[18px]" />}
          </button>
        </div>
        {input}
      </>
    );
  }

  return (
    <>
      {view === 'library' || view === 'device' ? (
        <>
          <LibrarySearch />
          <LibrarySort />
        </>
      ) : null}
      <button type="button" className="lh-tool" onClick={() => inputRef.current?.click()} disabled={isUploading}>
        {isUploading ? <LineIcon name="spinner" inherit size={16} className="bk-spin" aria-hidden="true" /> : <LineIcon name="upload" inherit size={16} aria-hidden="true" />}
        Upload EPUB
      </button>
      {input}
    </>
  );
}
