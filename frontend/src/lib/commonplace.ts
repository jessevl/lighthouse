/**
 * @file commonplace.ts
 * @description The Commonplace's rules, pure: highlights of books and of stories become one list of items; filters narrow it (books or stories, a colour, a search over the quote, the note, the source and the chapter), groups gather it by source (a book, or the story's feed), newest first or by source A to Z, and the Markdown export takes a whole list, a filter or one group.
 * Used by: components/commonplace/CommonplaceView.
 */
import { highlightHue } from '@/lib/book-highlights';
import { highlightsMarkdown, type ExportGroup } from '@/lib/highlights-markdown';
import type { HueName } from '@frameer/lib/hues';
import type { Book, BookHighlight, StoryHighlight } from '@/types/api';

export interface CommonplaceItem {
  /** Unique across both kinds. */
  key: string;
  id: string;
  kind: 'book' | 'article';
  /** The book, or the story's feed: what the item is grouped under. */
  groupId: string;
  groupTitle: string;
  /** A book's author; a feed has none. */
  creator: string;
  /** What the item came from inside its group: a story's title, author and link. Books have none. */
  story?: { id: string; title: string; url: string; author: string };
  chapter: string;
  text: string;
  note: string;
  color: string;
  hue: HueName;
  created_at: string;
  /** Where it opens: a book's CFI, or the story's id and offsets. */
  cfi?: string;
  bookId?: string;
  entryId?: string;
}

export type CommonplaceKind = 'all' | 'books' | 'articles';
export type CommonplaceSort = 'newest' | 'source';

export interface CommonplaceFilter {
  kind: CommonplaceKind;
  hue: HueName | null;
  query: string;
}

export const NO_FILTER: CommonplaceFilter = { kind: 'all', hue: null, query: '' };

export function fromBookHighlight(book: Pick<Book, 'id' | 'title' | 'author'>, h: BookHighlight): CommonplaceItem {
  return {
    key: `book:${h.id}`, id: h.id, kind: 'book', groupId: book.id, groupTitle: book.title, creator: book.author ?? '', chapter: h.chapter ?? '',
    text: h.text, note: h.note ?? '', color: h.color, hue: highlightHue(h.color), created_at: h.created_at, cfi: h.cfi_range, bookId: book.id,
  };
}

export function fromStoryHighlight(h: StoryHighlight): CommonplaceItem {
  return {
    key: `article:${h.id}`, id: h.id, kind: 'article', groupId: h.feed_id, groupTitle: h.feed_title || 'Saved links', creator: '',
    story: { id: h.entry_id, title: h.entry_title, url: h.entry_url, author: h.entry_author },
    chapter: '', text: h.text, note: h.note ?? '', color: h.color, hue: highlightHue(h.color), created_at: h.created_at, entryId: h.entry_id,
  };
}

const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

/** Whether an item passes the filter: kind and colour exactly, the query as every word found in the quote, note, source, story or chapter. */
export function matches(item: CommonplaceItem, filter: CommonplaceFilter): boolean {
  if (filter.kind === 'books' && item.kind !== 'book') return false;
  if (filter.kind === 'articles' && item.kind !== 'article') return false;
  if (filter.hue && item.hue !== filter.hue) return false;
  const words = fold(filter.query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = fold([item.text, item.note, item.groupTitle, item.creator, item.story?.title ?? '', item.chapter].join('\n'));
  return words.every((w) => hay.includes(w));
}

export function filterItems(items: readonly CommonplaceItem[], filter: CommonplaceFilter): CommonplaceItem[] {
  return items.filter((i) => matches(i, filter));
}

export function isFiltered(filter: CommonplaceFilter): boolean {
  return filter.kind !== 'all' || filter.hue !== null || filter.query.trim() !== '';
}

export interface CommonplaceGroup {
  key: string;
  kind: 'book' | 'article';
  id: string;
  title: string;
  creator: string;
  items: CommonplaceItem[];
}

const at = (i: { created_at: string }) => Date.parse(i.created_at) || 0;

/** Gathers items by source. Inside a group the newest is first; groups go newest first, or A to Z by source. */
export function groupItems(items: readonly CommonplaceItem[], sort: CommonplaceSort): CommonplaceGroup[] {
  const groups = new Map<string, CommonplaceGroup>();
  for (const item of items) {
    const key = `${item.kind}:${item.groupId}`;
    let g = groups.get(key);
    if (!g) {
      g = { key, kind: item.kind, id: item.groupId, title: item.groupTitle, creator: item.creator, items: [] };
      groups.set(key, g);
    }
    g.items.push(item);
  }
  const out = [...groups.values()];
  for (const g of out) g.items.sort((a, b) => at(b) - at(a));
  if (sort === 'source') out.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || a.key.localeCompare(b.key));
  else out.sort((a, b) => at(b.items[0]) - at(a.items[0]));
  return out;
}

/** An export group of the Markdown writer for one Commonplace group. */
export function exportGroup(g: CommonplaceGroup): ExportGroup {
  return {
    title: g.title,
    author: g.creator,
    highlights: g.items.map((i) => ({ text: i.text, note: i.note, chapter: i.chapter, created_at: i.created_at, from: i.story ? { title: i.story.title, url: i.story.url, author: i.story.author } : undefined })),
  };
}

/** The Markdown of a list of groups ('' when there are none). `heading` names a single source or the whole. */
export function commonplaceMarkdown(groups: readonly CommonplaceGroup[], heading = 'Highlights'): string {
  return highlightsMarkdown(groups.map(exportGroup), heading);
}

/** "12 highlights in 3 sources" for the bar. */
export function countLine(items: readonly CommonplaceItem[], groups: readonly CommonplaceGroup[]): string {
  const n = items.length;
  const books = groups.filter((g) => g.kind === 'book').length;
  const feeds = groups.length - books;
  const parts = [books ? `${books} ${books === 1 ? 'book' : 'books'}` : '', feeds ? `${feeds} ${feeds === 1 ? 'feed' : 'feeds'}` : ''].filter(Boolean);
  return `${n} ${n === 1 ? 'highlight' : 'highlights'}${parts.length ? ` in ${parts.join(' and ')}` : ''}`;
}
