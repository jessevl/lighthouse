/**
 * @file libraryModel.ts
 * @description The pure rules behind the Books pane and library: which status a book is in, the counts beside the status rows, the authors worth a row, how a status or author narrows the library, how it is sorted (titles without a leading article, authors by surname), the time left in a book, and the name of the pane row that is current (`booksRowOf`: the docked bar names it while the pane's heading names Books).
 * Used by: BooksPaneParts, BooksView, the book side panel, DesktopShell.
 */
import type { LineName } from '@/icons/LineIcon';
import type { Book, BookProgress } from '@/types/api';
import type { BooksViewId, BookStatusFilter } from '@/stores/books';
import { getBookPercentage, type LibrarySortMode } from './libraryFilters';

export type ProgressCache = Record<string, BookProgress>;

/** The pane's first four rows, one per view of the stage. */
export const VIEW_ROWS: Record<BooksViewId, { label: string; icon: LineName }> = {
  reading: { label: 'Reading now', icon: 'books' },
  library: { label: 'Library', icon: 'allboards' },
  highlights: { label: 'Highlights', icon: 'highlight' },
  device: { label: 'On this device', icon: 'download' },
};

export const STATUS_ROWS: ReadonlyArray<{ id: BookStatusFilter; label: string }> = [
  { id: 'unfinished', label: 'Unfinished' },
  { id: 'unread', label: 'Not started' },
  { id: 'reading', label: 'Reading' },
  { id: 'finished', label: 'Finished' },
];

/** The one status a book is in; 'unfinished' is a filter over two of them, never a status. */
/** The current pane row's name and glyph: a status or an author narrows the library and names it; otherwise the view's row. */
export function booksRowOf({ view, status, author, series, collection }: { view: BooksViewId; status: BookStatusFilter | null; author: string | null; series?: string | null; collection?: string | null }): { label: string; icon: LineName } {
  if (view === 'library' && status) return { label: STATUS_ROWS.find((row) => row.id === status)?.label ?? VIEW_ROWS.library.label, icon: VIEW_ROWS.library.icon };
  if (view === 'library' && author) return { label: author, icon: 'account' };
  if (view === 'library' && series) return { label: series, icon: 'books' };
  if (view === 'library' && collection) return { label: collection, icon: 'allboards' };
  return VIEW_ROWS[view];
}

export function bookStatus(percentage: number): Exclude<BookStatusFilter, 'unfinished'> {
  if (percentage >= 1) return 'finished';
  return percentage > 0 ? 'reading' : 'unread';
}

export function statusCounts(books: readonly Book[], progressCache: ProgressCache): Record<BookStatusFilter, number> {
  const counts: Record<BookStatusFilter, number> = { unfinished: 0, unread: 0, reading: 0, finished: 0 };
  for (const book of books) {
    const s = bookStatus(getBookPercentage(progressCache, book.id));
    counts[s] += 1;
    if (s !== 'finished') counts.unfinished += 1;
  }
  return counts;
}

/** Whether a book in `actual` shows under the `wanted` filter. */
export function matchesStatus(actual: Exclude<BookStatusFilter, 'unfinished'>, wanted: BookStatusFilter): boolean {
  return wanted === 'unfinished' ? actual !== 'finished' : actual === wanted;
}

export interface AuthorCount {
  author: string;
  count: number;
}

/** Authors with at least `minBooks` books, most books first (ties by name), at most `limit`. A lone book is not worth a row. */
export function topAuthors(books: readonly Book[], limit = 6, minBooks = 2): AuthorCount[] {
  const counts = new Map<string, number>();
  for (const book of books) {
    const author = (book.author || '').trim();
    if (author) counts.set(author, (counts.get(author) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= minBooks)
    .map(([author, count]) => ({ author, count }))
    .sort((a, b) => b.count - a.count || a.author.localeCompare(b.author))
    .slice(0, limit);
}

/** A title as a shelf files it: without a leading The, A or An ("The Hound of the Baskervilles" sits under H). */
export function titleSortKey(title: string): string {
  return title.trim().replace(/^(the|an|a)\s+/i, '').toLocaleLowerCase();
}

const SURNAME_PARTICLES = new Set([
  'van', 'von', 'de', 'der', 'den', 'des', 'du', 'la', 'le', 'les', 'di', 'da', 'del', 'della', 'ter', 'ten', 'te', "'t", 'zu', 'dos', 'das',
]);
const NAME_SUFFIX = /,?\s+(?:[JjSs]r\.?|II|III|IV)$/;
const isParticle = (word: string) => SURNAME_PARTICLES.has(word.toLocaleLowerCase());
const isCapitalised = (word: string) => word[0] !== word[0].toLocaleLowerCase();

/**
 * The surname a shelf files an author under. A trailing Jr., Sr., II, III or IV is dropped. "Surname, Given" names
 * use the part before the comma. Otherwise it is the last word together with the particles before it (van, de, le,
 * der, 't ...) when the first of them is capitalised, as English cites them ("Ursula K. Le Guin" under Le Guin, "Dick
 * Van Dyke" under Van Dyke); lowercase particles are set aside, the Dutch and library convention ("Vincent van Gogh"
 * under Gogh, "Johannes van der Waals" under Waals). The first word is always a given name ("Del Shannon" under
 * Shannon). No compound surnames otherwise: "Gabriel García Márquez" files under Márquez.
 */
export function authorSurname(author: string): string {
  const name = author.trim().replace(NAME_SUFFIX, '').trim();
  const comma = name.indexOf(',');
  if (comma > 0) {
    const words = name.slice(0, comma).trim().split(/\s+/);
    let first = 0;
    while (first < words.length - 1 && isParticle(words[first]) && !isCapitalised(words[first])) first += 1;
    return words.slice(first).join(' ');
  }
  const words = name.split(/\s+/);
  const last = words.length - 1;
  let first = last;
  while (first - 1 >= 1 && isParticle(words[first - 1])) first -= 1;
  return first < last && isCapitalised(words[first]) ? words.slice(first).join(' ') : words[last];
}

/** An author as a shelf files them: by surname (`authorSurname`), then the whole name. No author sorts last. */
export function authorSortKey(author: string | null | undefined): string {
  const name = (author || '').trim();
  if (!name) return '￿';
  return `${authorSurname(name)} ${name}`.toLocaleLowerCase();
}

const byTitle = (a: Book, b: Book) => titleSortKey(a.title).localeCompare(titleSortKey(b.title));

const toEpoch = (iso: string | null | undefined) => {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
};

export interface SeriesCount {
  series: string;
  count: number;
}

/** Every series of the library with its book count, by name (the pane's Series rows). A single book is a series too. */
export function seriesCounts(books: readonly Book[]): SeriesCount[] {
  const counts = new Map<string, number>();
  for (const book of books) {
    const series = (book.series || '').trim();
    if (series) counts.set(series, (counts.get(series) ?? 0) + 1);
  }
  return [...counts.entries()].map(([series, count]) => ({ series, count })).sort((a, b) => titleSortKey(a.series).localeCompare(titleSortKey(b.series)));
}

/** A series in reading order: by number, numberless books after the numbered ones, then by title. */
export function compareInSeries(a: Book, b: Book): number {
  const ia = a.series_index && a.series_index > 0 ? a.series_index : Infinity;
  const ib = b.series_index && b.series_index > 0 ? b.series_index : Infinity;
  if (ia !== ib) return ia < ib ? -1 : 1;
  return byTitle(a, b);
}

/** "Book 2": the book's number in its series. No "of N": the library may hold only some volumes, so a count would claim a series size nobody knows ("Book 1 of 2" beside "Book 5"). Empty without a number. */
export function seriesCaption(book: Book): string {
  const index = book.series_index ?? 0;
  if (!book.series || index <= 0) return '';
  return `Book ${index}`;
}

export interface SelectBooksArgs {
  books: readonly Book[];
  progressCache: ProgressCache;
  recentBookActivity: Record<string, string>;
  status: BookStatusFilter | null;
  author: string | null;
  /** A series: only its books, in reading order whatever the sort. */
  series?: string | null;
  /** A collection's book ids: only those books. */
  collectionIds?: ReadonlySet<string> | null;
  search: string;
  sort: LibrarySortMode;
  /** Only books saved on this device (the "On this device" view and offline mode). */
  offlineIds?: ReadonlySet<string> | null;
}

/** The library as the stage shows it: narrowed by status, author, search and offline, then sorted. */
export function selectBooks({ books, progressCache, recentBookActivity, status, author, series, collectionIds, search, sort, offlineIds }: SelectBooksArgs): Book[] {
  const q = search.trim().toLowerCase();
  const rows = books.filter((b) => {
    if (offlineIds && !offlineIds.has(String(b.id))) return false;
    if (status && !matchesStatus(bookStatus(getBookPercentage(progressCache, b.id)), status)) return false;
    if (author && (b.author || '').trim() !== author) return false;
    if (series && (b.series || '').trim() !== series) return false;
    if (collectionIds && !collectionIds.has(b.id)) return false;
    if (q && !b.title.toLowerCase().includes(q) && !(b.author || '').toLowerCase().includes(q)) return false;
    return true;
  });
  const activity = (b: Book) => Math.max(toEpoch(recentBookActivity[b.id]), toEpoch(progressCache[b.id]?.updated_at));
  const added = (b: Book) => toEpoch(b.created_at);
  if (series) return rows.sort(compareInSeries);
  switch (sort) {
    case 'title':
      return rows.sort(byTitle);
    case 'author':
      return rows.sort((a, b) => authorSortKey(a.author).localeCompare(authorSortKey(b.author)) || byTitle(a, b));
    case 'recent-added':
      return rows.sort((a, b) => added(b) - added(a));
    case 'recent-activity':
    default:
      return rows.sort((a, b) => activity(b) - activity(a) || added(b) - added(a));
  }
}

/** Minutes left in a whole book from its total reading minutes and the fraction read; null while the total is unknown. */
export function minutesLeftInBook(totalMinutes: number | undefined, percentage: number): number | null {
  if (!totalMinutes || totalMinutes <= 0) return null;
  const left = totalMinutes * (1 - Math.min(Math.max(percentage, 0), 1));
  return Math.ceil(left);
}
