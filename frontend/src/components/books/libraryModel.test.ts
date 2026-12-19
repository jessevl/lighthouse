import { describe, expect, it } from 'vitest';
import type { Book } from '@/types/api';
import { useBooksStore } from '@/stores/books';
import { authorSortKey, authorSurname, booksRowOf, bookStatus, minutesLeftInBook, compareInSeries, selectBooks, seriesCaption, seriesCounts, statusCounts, titleSortKey, topAuthors } from './libraryModel';

const book = (id: string, title: string, author: string, created = '2026-01-01T00:00:00Z'): Book => ({
  id, user_id: '1', title, author, publisher: '', language: 'en', description: '', cover_path: '', epub_path: '',
  file_size: 0, isbn: '', tags: [], metadata: {}, created_at: created, updated_at: created,
});
const progress = (percentage: number, updated_at = '2026-02-01T00:00:00Z') => ({ cfi: '', percentage, chapter: '', updated_at });

const books = [book('1', 'Alpha', 'Mila Venn'), book('2', 'Beta', 'Mila Venn', '2026-03-01T00:00:00Z'), book('3', 'Gamma', 'Teo Marsh'), book('4', 'Delta', '')];
const cache = { 1: progress(0.4), 2: progress(1, '2026-04-01T00:00:00Z'), 3: progress(0) };

describe('bookStatus', () => {
  it('splits not started, reading and finished', () => {
    expect(bookStatus(0)).toBe('unread');
    expect(bookStatus(0.01)).toBe('reading');
    expect(bookStatus(0.99)).toBe('reading');
    expect(bookStatus(1)).toBe('finished');
  });
});

describe('statusCounts', () => {
  it('counts a book with no progress as not started', () => {
    expect(statusCounts(books, cache)).toEqual({ unfinished: 3, unread: 2, reading: 1, finished: 1 });
  });
});

describe('the default status', () => {
  it('opens the library on Unfinished', () => {
    expect(useBooksStore.getState().libraryStatus).toBe('unfinished');
  });
});

describe('topAuthors', () => {
  it('lists authors with two or more books, most first', () => {
    expect(topAuthors(books)).toEqual([{ author: 'Mila Venn', count: 2 }]);
  });
  it('can include single-book authors', () => {
    expect(topAuthors(books, 6, 1).map((a) => a.author)).toEqual(['Mila Venn', 'Teo Marsh']);
  });
});

describe('selectBooks', () => {
  const base = { books, progressCache: cache, recentBookActivity: {}, status: null, author: null, search: '', sort: 'title' as const };
  it('narrows by status', () => {
    expect(selectBooks({ ...base, status: 'reading' }).map((b) => b.id)).toEqual(['1']);
    // Unfinished is not finished, not started included
    expect(selectBooks({ ...base, status: 'unfinished', sort: 'title' }).map((b) => b.id)).toEqual(['1', '4', '3']);
  });
  it('narrows by author and search', () => {
    expect(selectBooks({ ...base, author: 'Mila Venn' }).map((b) => b.title)).toEqual(['Alpha', 'Beta']);
    expect(selectBooks({ ...base, search: 'marsh' }).map((b) => b.id)).toEqual(['3']);
  });
  it('keeps only offline books when asked', () => {
    expect(selectBooks({ ...base, offlineIds: new Set(['3']) }).map((b) => b.id)).toEqual(['3']);
  });
  it('sorts by recent activity, then by the date added', () => {
    expect(selectBooks({ ...base, sort: 'recent-activity' }).map((b) => b.id)).toEqual(['2', '1', '3', '4']);
  });
  it('files titles without a leading article, and authors by surname then title', () => {
    const shelf = [book('1', 'The Hound', 'Arthur Conan Doyle'), book('2', 'Emma', 'Jane Austen'), book('3', 'A Study in Scarlet', 'Arthur Conan Doyle'), book('4', 'Anthem', '')];
    expect(selectBooks({ ...base, books: shelf, progressCache: {}, sort: 'title' }).map((b) => b.title)).toEqual(['Anthem', 'Emma', 'The Hound', 'A Study in Scarlet']);
    expect(selectBooks({ ...base, books: shelf, progressCache: {}, sort: 'author' }).map((b) => b.id)).toEqual(['2', '1', '3', '4']);
  });
});

describe('sort keys', () => {
  it('drop a leading The, A or An but not a word that starts with one', () => {
    expect(titleSortKey('The Hound of the Baskervilles')).toBe('hound of the baskervilles');
    expect(titleSortKey('An Ideal Husband')).toBe('ideal husband');
    expect(titleSortKey('Anthem')).toBe('anthem');
    expect(titleSortKey('Theodora')).toBe('theodora');
  });
  it('file an author by the last word of the name, and no author last', () => {
    expect(authorSortKey('Mary Wollstonecraft Shelley')).toBe('shelley mary wollstonecraft shelley');
    expect(authorSortKey('').localeCompare(authorSortKey('Zola'))).toBeGreaterThan(0);
  });
  it('keep a capitalised particle with the surname and set a lowercase one aside', () => {
    expect(authorSurname('Ursula K. Le Guin')).toBe('Le Guin');
    expect(authorSurname('Dick Van Dyke')).toBe('Van Dyke');
    expect(authorSurname('Vincent van Gogh')).toBe('Gogh');
    expect(authorSurname('Ludwig van Beethoven')).toBe('Beethoven');
    expect(authorSurname('Johannes van der Waals')).toBe('Waals');
    expect(authorSurname("Gerard 't Hooft")).toBe('Hooft');
  });
  it('drop a suffix, with or without a comma', () => {
    expect(authorSurname('Martin Luther King Jr.')).toBe('King');
    expect(authorSurname('Martin Luther King, Jr.')).toBe('King');
    expect(authorSurname('Kurt Vonnegut Jr')).toBe('Vonnegut');
    expect(authorSurname('Henry Louis Gates III')).toBe('Gates');
  });
  it('read "Surname, Given", one-word names and the rest by the last word', () => {
    expect(authorSurname('Tolkien, J. R. R.')).toBe('Tolkien');
    expect(authorSurname('van Gogh, Vincent')).toBe('Gogh');
    expect(authorSurname('Plato')).toBe('Plato');
    expect(authorSurname('Gabriel García Márquez')).toBe('Márquez');
    expect(authorSurname('Del Shannon')).toBe('Shannon');
  });
  it('shelve particles and suffixes where readers look for them', () => {
    const names = ['Martin Luther King Jr.', 'Ursula K. Le Guin', 'Vincent van Gogh', 'Plato', 'Jane Austen'];
    expect([...names].sort((a, b) => authorSortKey(a).localeCompare(authorSortKey(b)))).toEqual(
      ['Jane Austen', 'Vincent van Gogh', 'Martin Luther King Jr.', 'Ursula K. Le Guin', 'Plato'],
    );
  });
});

describe('minutesLeftInBook', () => {
  it('scales the whole-book time by what is left', () => {
    expect(minutesLeftInBook(300, 0.5)).toBe(150);
    expect(minutesLeftInBook(220, 0.41)).toBe(130);
  });
  it('is null while the total is unknown', () => {
    expect(minutesLeftInBook(undefined, 0.5)).toBeNull();
    expect(minutesLeftInBook(0, 0.5)).toBeNull();
  });
});

describe('booksRowOf', () => {
  it('names the pane row that is current: a view, a status or an author', () => {
    expect(booksRowOf({ view: 'reading', status: 'unfinished', author: null })).toEqual({ label: 'Reading now', icon: 'books' });
    expect(booksRowOf({ view: 'library', status: null, author: null })).toEqual({ label: 'Library', icon: 'allboards' });
    expect(booksRowOf({ view: 'library', status: 'unread', author: null }).label).toBe('Not started');
    expect(booksRowOf({ view: 'library', status: null, author: 'Mila Venn' })).toEqual({ label: 'Mila Venn', icon: 'account' });
    expect(booksRowOf({ view: 'highlights', status: null, author: null }).label).toBe('Highlights');
    expect(booksRowOf({ view: 'device', status: null, author: null }).label).toBe('On this device');
  });
});

describe('series', () => {
  const inSeries = (id: string, title: string, series: string, index: number): Book => ({ ...book(id, title, 'Ada'), series, series_index: index });
  const saga = [inSeries('a', 'Zed', 'Saga', 3), inSeries('b', 'Mid', 'Saga', 1.5), inSeries('c', 'Aaa', 'Saga', 0), inSeries('d', 'One', 'Saga', 1), inSeries('e', 'Other', 'Trio', 1), book('f', 'Alone', 'Ada')];

  it('counts the series by name and leaves out books without one', () => {
    expect(seriesCounts(saga)).toEqual([{ series: 'Saga', count: 4 }, { series: 'Trio', count: 1 }]);
  });
  it('sorts a series by number, numberless books last', () => {
    expect([...saga.slice(0, 4)].sort(compareInSeries).map((b) => b.title)).toEqual(['One', 'Mid', 'Zed', 'Aaa']);
  });
  it('shows a series in order whatever the sort, and only its books', () => {
    const shown = selectBooks({ books: saga, progressCache: {}, recentBookActivity: {}, status: null, author: null, series: 'Saga', search: '', sort: 'title' });
    expect(shown.map((b) => b.id)).toEqual(['d', 'b', 'a', 'c']);
  });
  it('shows a collection only by its ids', () => {
    const shown = selectBooks({ books: saga, progressCache: {}, recentBookActivity: {}, status: null, author: null, collectionIds: new Set(['e', 'f']), search: '', sort: 'title' });
    expect(shown.map((b) => b.id).sort()).toEqual(['e', 'f']);
  });
  it('captions a book by its place, with the size only when the library holds that many', () => {
    expect(seriesCaption(saga[3])).toBe('Book 1');
    expect(seriesCaption(saga[1])).toBe('Book 1.5');
    expect(seriesCaption({ ...saga[0], series_index: 7 })).toBe('Book 7');
    // One form whatever the library holds: no "of N" that would contradict a "Book 5" beside it.
    expect(seriesCaption({ ...saga[0], series_index: 5 })).toBe('Book 5');
    expect(seriesCaption(saga[2])).toBe('');
    expect(seriesCaption(saga[5])).toBe('');
  });
  it('names a series row in the bar', () => {
    expect(booksRowOf({ view: 'library', status: null, author: null, series: 'Saga' }).label).toBe('Saga');
    expect(booksRowOf({ view: 'library', status: null, author: null, collection: 'Summer' }).label).toBe('Summer');
  });
});
