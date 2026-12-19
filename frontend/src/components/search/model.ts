/**
 * @file model.ts
 * @description The search palette's data model, with no React: the scopes, the rows each scope shows and their groups, the counts on the scope tabs, and the matching of followed feeds and folders. A row's index in `flatRows(groups)` is what the keyboard moves through.
 * Used by: SearchModal.
 */
import type { Book, Category, Entry, Feed } from '@/types/api';

export type Scope = 'all' | 'stories' | 'feeds' | 'episodes' | 'videos' | 'books';

export const SCOPES: ReadonlyArray<{ id: Scope; label: string }> = [
  { id: 'all', label: 'Everything' },
  { id: 'stories', label: 'Stories' },
  { id: 'feeds', label: 'Feeds' },
  { id: 'episodes', label: 'Episodes' },
  { id: 'videos', label: 'Videos' },
  { id: 'books', label: 'Books' },
];

/** The scope Tab (1) or Shift+Tab (-1) moves to, wrapping round. */
export function stepScope(current: Scope, direction: 1 | -1): Scope {
  const i = SCOPES.findIndex((s) => s.id === current);
  return SCOPES[(i + direction + SCOPES.length) % SCOPES.length].id;
}

export type ActionId = 'mark-read' | 'listen';

export type Row =
  | { kind: 'entry'; key: string; entry: Entry }
  | { kind: 'book'; key: string; book: Book }
  /** A podcast episode: choosing it plays it. */
  | { kind: 'episode'; key: string; entry: Entry }
  /** A video: choosing it opens the Watch video view. */
  | { kind: 'video'; key: string; entry: Entry }
  | { kind: 'feed'; key: string; feed: Feed }
  | { kind: 'folder'; key: string; category: Category }
  /** A feed found at the web address typed, not followed yet. */
  | { kind: 'found'; key: string; url: string; title: string }
  /** The web address typed, to look into. */
  | { kind: 'host'; key: string; host: string; url: string }
  | { kind: 'action'; key: string; action: ActionId; count: number }
  /** The rest of a kind that Everything cut short: choosing it opens that kind's tab. */
  | { kind: 'more'; key: string; scope: Scope; label: string }
  /** Search YouTube for the typed text in Watch (its own results, nothing followed). */
  | { kind: 'youtube'; key: string; query: string };

export interface Group {
  id: string;
  label: string;
  rows: Row[];
}

export interface SearchInputs {
  scope: Scope;
  stories: Entry[];
  /** The computer voice is there (Compass): stories can be listened to. Absent means yes. */
  canListen?: boolean;
  episodes: Entry[];
  videos: Entry[];
  books: Book[];
  feeds: Feed[];
  folders: Category[];
  found: Array<{ url: string; title: string }>;
  host: { host: string; url: string } | null;
  /** The typed text, for the Search YouTube row. */
  query?: string;
  /** The server's totals, for "N more episodes" under a cut-short group in Everything. */
  totals?: { stories: number; episodes: number; videos: number };
}

/** How many rows of each kind Everything shows; the tabs show them all. */
const PEEK = { stories: 5, feeds: 4, episodes: 3, videos: 3, books: 3 } as const;

/**
 * The hits whose title holds the most typed words first (a word in the body is a weaker match than one in the title); equal scores keep the
 * server's order, so the newest of them stay on top.
 */
export function rankByTitle<T extends { title: string }>(items: T[], terms: string[]): T[] {
  const lower = terms.map((t) => t.toLowerCase()).filter(Boolean);
  if (lower.length === 0) return items;
  const score = (item: T) => {
    const title = item.title.toLowerCase();
    return lower.reduce((n, t) => n + (title.includes(t) ? 1 : 0), 0);
  };
  return items
    .map((item, index) => ({ item, index, score: score(item) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((x) => x.item);
}

/** True when the title shows none of the typed words, so the row has to say where the match is. */
export const titleLacksTerms = (title: string, terms: string[]): boolean => {
  const lower = title.toLowerCase();
  return terms.length > 0 && !terms.some((t) => t && lower.includes(t.toLowerCase()));
};

/** Followed feeds and folders whose title or address holds every typed word. */
export function matchFeedsAndFolders(
  words: string[],
  feeds: Feed[],
  categories: Category[],
): { feeds: Feed[]; folders: Category[] } {
  const lower = words.map((w) => w.toLowerCase());
  if (lower.length === 0) return { feeds: [], folders: [] };
  const all = (haystack: string) => lower.every((w) => haystack.includes(w));
  return {
    feeds: feeds.filter((f) => all(`${f.title} ${f.site_url} ${f.feed_url}`.toLowerCase())),
    folders: categories.filter((c) => all(c.title.toLowerCase())),
  };
}

function feedRows(input: SearchInputs, limit: number): Row[] {
  const rows: Row[] = [];
  if (input.host) rows.push({ kind: 'host', key: `host-${input.host.host}`, host: input.host.host, url: input.host.url });
  for (const f of input.found) rows.push({ kind: 'found', key: `found-${f.url}`, url: f.url, title: f.title });
  for (const c of input.folders) rows.push({ kind: 'folder', key: `folder-${c.id}`, category: c });
  for (const f of input.feeds) rows.push({ kind: 'feed', key: `feed-${f.id}`, feed: f });
  return rows.slice(0, limit);
}

/** How many feed, folder and address rows match (the Feeds tab's count). */
export const feedRowCount = (input: SearchInputs): number => feedRows(input, Infinity).length;

/** The groups a scope shows, in order. Empty groups are left out. */
export function buildGroups(input: SearchInputs): Group[] {
  const { scope } = input;
  const everything = scope === 'all';
  const groups: Group[] = [];
  const add = (id: string, label: string, rows: Row[]) => {
    if (rows.length > 0) groups.push({ id, label, rows });
  };

  const more = (kind: 'stories' | 'episodes' | 'videos', shown: number, one: string, many: string): Row[] => {
    const rest = (input.totals?.[kind] ?? shown) - shown;
    return everything && rest > 0 ? [{ kind: 'more', key: `more-${kind}`, scope: kind, label: `${rest.toLocaleString('en-GB')} more ${rest === 1 ? one : many}` }] : [];
  };
  if (everything || scope === 'stories') {
    const list = everything ? input.stories.slice(0, PEEK.stories) : input.stories;
    add('stories', 'Stories', [...list.map((entry): Row => ({ kind: 'entry', key: `entry-${entry.id}`, entry })), ...more('stories', list.length, 'story', 'stories')]);
  }
  if (everything || scope === 'feeds') {
    add('feeds', 'Feeds and folders', feedRows(input, everything ? PEEK.feeds : Infinity));
  }
  if (everything || scope === 'episodes') {
    const list = everything ? input.episodes.slice(0, PEEK.episodes) : input.episodes;
    add('episodes', 'Episodes', [...list.map((entry): Row => ({ kind: 'episode', key: `episode-${entry.id}`, entry })), ...more('episodes', list.length, 'episode', 'episodes')]);
  }
  if (everything || scope === 'videos') {
    const list = everything ? input.videos.slice(0, PEEK.videos) : input.videos;
    add('videos', 'Videos', [...list.map((entry): Row => ({ kind: 'video', key: `video-${entry.id}`, entry })), ...more('videos', list.length, 'video', 'videos')]);
  }
  if ((everything || scope === 'videos') && input.query?.trim()) {
    add('youtube', 'YouTube', [{ kind: 'youtube', key: 'youtube-search', query: input.query.trim() }]);
  }
  if (everything || scope === 'books') {
    const list = everything ? input.books.slice(0, PEEK.books) : input.books;
    add('books', 'Books', list.map((book) => ({ kind: 'book', key: `book-${book.id}`, book })));
  }
  if ((everything || scope === 'stories') && input.stories.length > 0) {
    const count = input.stories.length;
    add('actions', 'Actions', [
      { kind: 'action', key: 'action-mark-read', action: 'mark-read', count },
      ...(input.canListen !== false ? [{ kind: 'action' as const, key: 'action-listen', action: 'listen' as const, count }] : []),
    ]);
  }
  return groups;
}

export const flatRows = (groups: Group[]): Row[] => groups.flatMap((g) => g.rows);

export interface ScopeCounts {
  stories: number;
  feeds: number;
  episodes: number;
  videos: number;
  books: number;
}

/** The numbers on the scope tabs: the server's totals for stories and books, and the feeds and folders matched here. */
export function scopeCounts(input: {
  storiesTotal: number;
  booksTotal: number;
  feedRowCount: number;
  episodesTotal?: number;
  videosTotal?: number;
}): ScopeCounts {
  return {
    stories: input.storiesTotal,
    feeds: input.feedRowCount,
    episodes: input.episodesTotal ?? 0,
    videos: input.videosTotal ?? 0,
    books: input.booksTotal,
  };
}

/** What a row opens when it is the "open original" key: the story's address, or a feed's site. */
export function originalUrl(row: Row): string | null {
  switch (row.kind) {
    case 'entry':
    case 'episode':
    case 'video':
      return row.entry.url || null;
    case 'feed':
      return row.feed.site_url || null;
    case 'found':
    case 'host':
      return row.url;
    default:
      return null;
  }
}
