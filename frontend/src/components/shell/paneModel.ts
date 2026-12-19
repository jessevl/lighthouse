/**
 * @file paneModel.ts
 * @description The shell's navigation model as pure functions: which rail section and which pane row a view (the entries-store filter) belongs to, the view each row selects, and the docked bar's title, icon and count text.
 * The bar starts one level below the section while the pane docks: the pane's heading row, in line with the bar, names the section, so a bar that would say "Books" or "Feeds" names the pane row that is current instead (Reading now, Manage feeds). Floating or collapsed, the pane's heading is not beside it and the bar names the section.
 * Today is a rail section of its own (mediaType 'today', the edition) with no pane; the Feeds section holds All feeds, Read later, pinned feeds and folders. All feeds is the list of every story (the View menu's Show flips Unread and All).
 * Used by: Rail, the panes, DockedBar, DesktopShell.
 */
import type { LineName } from '@/icons/LineIcon';
import type { ViewSelection } from '@/hooks/useViewNavigation';
import type { Category, Feed, FeedCounters } from '@/types/api';
import { articleFeedsOf } from '@/lib/feed-kind';

export interface ViewFilter {
  feedId: string | null;
  categoryId: string | null;
  starred: boolean;
  status: 'unread' | 'read' | 'all';
  mediaType: 'all' | 'books' | 'feeds' | 'readlater' | 'today' | 'listen' | 'watch';
  /** A saved view on screen. */
  viewId?: string | null;
}

export type SectionId = 'today' | 'feeds' | 'listen' | 'watch' | 'books';
export type ReadingRowId = 'all' | 'readlater';

/** The current pane row of the Feeds section. */
export type CurrentRow =
  | { kind: 'row'; id: ReadingRowId }
  | { kind: 'feed'; id: string }
  | { kind: 'category'; id: string }
  | { kind: 'view'; id: string }
  | null;

/** The rail section of a view. Anything else reads as Feeds. */
export function sectionOf(filter: Pick<ViewFilter, 'mediaType'>): SectionId {
  if (filter.mediaType === 'today') return 'today';
  if (filter.mediaType === 'books') return 'books';
  if (filter.mediaType === 'listen') return 'listen';
  if (filter.mediaType === 'watch') return 'watch';
  return 'feeds';
}

/** The pane row that is current for a Feeds view (null on Today, which has no pane). */
export function currentReadingRow(filter: ViewFilter): CurrentRow {
  if (sectionOf(filter) !== 'feeds' || filter.mediaType === 'feeds') return null;
  if (filter.viewId) return { kind: 'view', id: filter.viewId };
  if (filter.mediaType === 'readlater') return { kind: 'row', id: 'readlater' };
  if (filter.feedId) return { kind: 'feed', id: filter.feedId };
  if (filter.categoryId) return { kind: 'category', id: filter.categoryId };
  return { kind: 'row', id: 'all' };
}

/** The base of a feed or folder selection: every story, read ones included (they step back in the list, entries.css). */
export const READING_LIST: ViewSelection = { feedId: null, categoryId: null, starred: false, status: 'all', mediaType: 'all' };

/** The view each Feeds row selects: All feeds shows every story, Read later the stories kept (mediaType 'readlater'). */
export function selectionForRow(id: ReadingRowId): ViewSelection {
  switch (id) {
    case 'all':
      return { ...READING_LIST };
    case 'readlater':
      return { ...READING_LIST, mediaType: 'readlater', status: 'all' };
  }
}

export const SECTION_SELECTION: Record<SectionId, ViewSelection> = {
  today: { ...READING_LIST, mediaType: 'today' },
  feeds: { ...READING_LIST },
  listen: { feedId: null, categoryId: null, starred: false, status: 'all', mediaType: 'listen' },
  watch: { feedId: null, categoryId: null, starred: false, status: 'all', mediaType: 'watch' },
  books: { feedId: null, categoryId: null, starred: false, status: 'all', mediaType: 'books' },
};

export const ROW_LABEL: Record<ReadingRowId, string> = {
  all: 'All feeds',
  readlater: 'Read later',
};

/** The Today rail button's glyph (the edition). */
export const TODAY_ICON: LineName = 'edition';

export const ROW_ICON: Record<ReadingRowId, LineName> = {
  all: 'allboards',
  readlater: 'readlater',
};

export interface BarInfo {
  title: string;
  /** A row icon, or a feed/folder/section marker the bar draws itself. */
  icon: { kind: 'line'; name: LineName } | { kind: 'feed'; feed: Feed } | { kind: 'folder'; id: string };
}

/** While the pane docks, the views whose bar would name their section name the pane row instead. */
export interface BelowSection {
  /** The pane docks, and its heading row names the section. */
  docked: boolean;
  /** Books' current pane row (`booksRowOf`). */
  booksRow?: { label: string; icon: LineName };
}

/** The docked bar's name and icon for a view. */
export function barInfo(filter: ViewFilter, feeds: Feed[], categories: Category[], below: BelowSection = { docked: false }, viewName?: string): BarInfo {
  const section = sectionOf(filter);
  if (section === 'books') {
    return below.docked && below.booksRow ? { title: below.booksRow.label, icon: { kind: 'line', name: below.booksRow.icon } } : { title: 'Books', icon: { kind: 'line', name: 'books' } };
  }
  if (section === 'listen') return { title: 'Listen', icon: { kind: 'line', name: 'listen' } };
  if (section === 'watch') return { title: 'Watch', icon: { kind: 'line', name: 'watch' } };
  if (section === 'today') return { title: 'Today', icon: { kind: 'line', name: TODAY_ICON } };
  if (filter.mediaType === 'feeds') return below.docked ? { title: 'Manage feeds', icon: { kind: 'line', name: 'managefeeds' } } : { title: 'Feeds', icon: { kind: 'line', name: 'feeds' } };
  const current = currentReadingRow(filter);
  if (current?.kind === 'view') return { title: viewName ?? 'View', icon: { kind: 'line', name: 'search' } };
  if (current?.kind === 'feed') {
    const feed = feeds.find((f) => f.id === current.id);
    return feed ? { title: feed.title, icon: { kind: 'feed', feed } } : { title: 'Feed', icon: { kind: 'line', name: 'feeds' } };
  }
  if (current?.kind === 'category') {
    return { title: categories.find((c) => c.id === current.id)?.title ?? 'Folder', icon: { kind: 'folder', id: current.id } };
  }
  const id: ReadingRowId = current?.kind === 'row' ? current.id : 'all';
  // A "Show read" view (status read) has no row of its own.
  if (!current) return { title: 'Read', icon: { kind: 'line', name: 'unread' } };
  return { title: ROW_LABEL[id], icon: { kind: 'line', name: ROW_ICON[id] } };
}

/** Unread stories across Feeds. With `feeds`, only the article feeds among them count: shows, channels, and feeds the list does not hold (the pane passes article feeds only) are left out. */
export function totalUnread(counters: FeedCounters | null, feeds?: Feed[]): number {
  if (!counters) return 0;
  const keep = feeds ? new Set(articleFeedsOf(feeds).map((f) => f.id)) : null;
  return Object.entries(counters.unreads).reduce((a, [id, n]) => (keep && !keep.has(id) ? a : a + n), 0);
}

/** Unread stories of a view, from the counters; null when the view has no meaningful unread count. */
export function unreadOf(filter: ViewFilter, counters: FeedCounters | null, feeds: Feed[]): number | null {
  if (sectionOf(filter) !== 'feeds' || filter.mediaType === 'feeds' || filter.mediaType === 'readlater') return null;
  if (!counters) return 0;
  if (filter.viewId) return null;
  if (filter.feedId) return counters.unreads[filter.feedId] ?? 0;
  if (filter.categoryId) {
    return feeds.filter((f) => f.category?.id === filter.categoryId).reduce((sum, f) => sum + (counters.unreads[f.id] ?? 0), 0);
  }
  return totalUnread(counters, feeds);
}

const DATE = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

/** "128 unread · Thursday 22 October": the quiet count beside the bar's title. */
export function countText(unread: number | null, keptTotal: number | null, now: Date = new Date()): string {
  const parts: string[] = [];
  if (keptTotal !== null) parts.push(`${keptTotal.toLocaleString('en-GB')} kept`);
  else if (unread !== null) parts.push(`${unread.toLocaleString('en-GB')} unread`);
  parts.push(DATE.format(now));
  return parts.join(' · ');
}
