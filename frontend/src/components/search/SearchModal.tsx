/**
 * @file SearchModal.tsx
 * @description The search palette: a 900x640 dialog with the search row, scope tabs with counts, 56 px result rows beside a 320 px preview, and a footer of key hints. On a phone it is a full sheet without the preview.
 * Matches are marked with <mark> in titles and the preview (text nodes only, never injected HTML). Keys: Up/Down move, Enter opens, Cmd/Ctrl+Enter opens the original, Shift+Enter marks the results read, Tab and Shift+Tab change scope, Esc closes.
 * Following a web address subscribes directly (the Subscribe dialog takes no starting address) into the first folder.
 * Used by: ShellModals.
 */
import { closestOf } from '@/lib/event-target';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { EmptyState } from '@/components/ui/EmptyState';
import { FeedIcon } from '@/components/feeds/FeedIcon';
import { LineIcon, hueVar, type LineName } from '@/icons';
import { useFeedHue } from '@/stores/hues';
import { useEntriesStore } from '@/stores/entries';
import { useAiCan } from '@/stores/ai';
import { useFeedsStore } from '@/stores/feeds';
import { useToastsStore } from '@/stores/toasts';
import { queueEntries } from '@/lib/listen-queue';
import { enqueue, playNow } from '@/lib/player/api';
import { READ_LATER_CHANGED, isReadLater, toggleReadLater } from '@/lib/read-later';
import {
  highlightTerms,
  htmlToText,
  queryTokens,
  snippetAround,
  splitHighlight,
  toFtsQuery,
  urlFromQuery,
} from '@/lib/search-query';
import { formatRelativeTime } from '@/lib/utils';
import { isArticleFeed } from '@/lib/feed-kind';
import {
  DATE_CHOICES,
  afterHours,
  hasFilters,
  parseSearch,
  suggestViewName,
  withAfter,
  withFeed,
  withFolder,
  withLater,
  withUnread,
} from '@/lib/search-filters';
import { useViewsStore } from '@/stores/views';
import type { Book, Category, Entry, Feed } from '@/types/api';
import {
  SCOPES,
  buildGroups,
  feedRowCount,
  flatRows,
  matchFeedsAndFolders,
  originalUrl,
  rankByTitle,
  scopeCounts,
  stepScope,
  titleLacksTerms,
  type ActionId,
  type Group,
  type Row,
  type Scope,
} from './model';
import { NO_RESULTS, useDiscoveredFeeds, useRetentionDays, useSearchData } from './useSearchData';
import './search.css';

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  feeds: Feed[];
  categories: Category[];
  /** The view on screen: in Books the palette starts on the Books tab. */
  mediaType?: string;
  onSelectEntry: (entry: Entry) => void;
  onSelectFeed: (feedId: string) => void;
  onSelectCategory: (categoryId: string) => void;
  onOpenBook: (book: Book) => void;
  /** Choosing a video: select Watch and open the video view. */
  onOpenVideo: (entryId: string) => void;
  /** Search YouTube for the typed text: select Watch and open its search page. */
  onSearchYouTube: (query: string) => void;
}

type FollowState = 'busy' | 'done' | 'failed';

/** Text with the matched words in <mark>. */
function Marked({ text, terms }: { text: string; terms: string[] }) {
  return (
    <>
      {splitHighlight(text, terms).map((piece, i) =>
        piece.match ? (
          <mark key={i} className="sp-mark">
            {piece.text}
          </mark>
        ) : (
          piece.text
        ),
      )}
    </>
  );
}

/** The row's second line: where the feed and age are, or, when the title shows no typed word, the passage that matched with it marked. */
function RowNote({ entry, terms, meta }: { entry: Entry; terms: string[]; meta: string }) {
  const lacks = titleLacksTerms(entry.title, terms);
  const snippet = lacks ? snippetAround(htmlToText(entry.content || ''), terms, 90) : '';
  return (
    <small data-match={snippet ? '' : undefined}>
      {snippet ? <Marked text={snippet} terms={terms} /> : meta}
    </small>
  );
}

function FeedFav({ feed }: { feed: Feed }) {
  const hue = useFeedHue(feed.id);
  return (
    <span className="sp-fav" style={{ background: hueVar(hue, 'fill'), boxShadow: `0 0 0 1.5px ${hueVar(hue, 'stroke')}` }}>
      <FeedIcon feedId={feed.id} iconId={feed.icon?.icon_id} size={18} />
    </span>
  );
}

function LetterFav({ label, hueFeedId }: { label: string; hueFeedId?: string }) {
  const hue = useFeedHue(hueFeedId ?? '');
  return (
    <span className="sp-fav" style={{ background: hueVar(hue, 'fill'), boxShadow: `0 0 0 1.5px ${hueVar(hue, 'stroke')}` }}>
      {label.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Icon({ name }: { name: LineName }) {
  return (
    <span className="sp-ico">
      <LineIcon name={name} size={20} />
    </span>
  );
}

const ageOf = (iso: string) => formatRelativeTime(iso);

export function SearchModal({
  isOpen,
  onClose,
  feeds,
  categories,
  mediaType,
  onSelectEntry,
  onSelectFeed,
  onSelectCategory,
  onOpenBook,
  onOpenVideo,
  onSearchYouTube,
}: SearchModalProps) {
  const isMobile = useIsMobile();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [naming, setNaming] = useState(false);
  const [viewName, setViewName] = useState('');
  const [selectedRaw, setSelected] = useState(0);
  const [follows, setFollows] = useState<Record<string, FollowState>>({});
  const [, setSavedTick] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Each opening starts fresh, on Books when a book is what is on screen.
  const [wasOpen, setWasOpen] = useState(false);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setQuery('');
      setScope(mediaType === 'books' ? 'books' : 'all');
      setNaming(false);
      setSelected(0);
      setFollows({});
    }
  }
  useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => opener?.focus?.();
  }, [isOpen]);

  useEffect(() => {
    const bump = () => setSavedTick((n) => n + 1);
    window.addEventListener(READ_LATER_CHANGED, bump);
    return () => window.removeEventListener(READ_LATER_CHANGED, bump);
  }, []);

  // The typed filters (feed:, in:, is:, after:) are read out of the text; what is left is searched.
  const parsed = useMemo(() => parseSearch(query, feeds, categories), [query, feeds, categories]);
  const text = parsed.text;
  const { data, loading } = useSearchData({ enabled: isOpen, text, parsed });
  const { found, looking } = useDiscoveredFeeds(isOpen, text);
  const retentionDays = useRetentionDays(isOpen);

  const words = useMemo(() => queryTokens(text), [text]);
  const terms = useMemo(() => highlightTerms(text), [text]);
  const filtered = hasFilters(parsed);
  const hasQuery = toFtsQuery(text) !== '' || filtered;

  const feedById = useMemo(() => new Map(feeds.map((f) => [f.id, f])), [feeds]);
  const folderTitle = useCallback(
    (entry: Entry) => entry.feed?.category?.title ?? feedById.get(entry.feed_id)?.category?.title ?? '',
    [feedById],
  );

  const canListen = useAiCan('voice');
  const followedUrls = useMemo(() => new Set(feeds.map((f) => f.feed_url)), [feeds]);
  const inputs = useMemo(() => {
    const matched = hasQuery ? matchFeedsAndFolders(words, feeds, categories) : { feeds: [], folders: [] };
    const address = hasQuery ? urlFromQuery(text) : null;
    const base = {
      scope,
      canListen,
      stories: hasQuery ? rankByTitle(data.stories, words) : NO_RESULTS.stories,
      episodes: hasQuery ? rankByTitle(data.episodes, words) : NO_RESULTS.episodes,
      videos: hasQuery ? rankByTitle(data.videos, words) : NO_RESULTS.videos,
      totals: hasQuery ? { stories: data.storiesTotal, episodes: data.episodesTotal, videos: data.videosTotal } : undefined,
      books: hasQuery ? data.books : NO_RESULTS.books,
      feeds: matched.feeds,
      folders: matched.folders,
      found: found.filter((f) => !followedUrls.has(f.url)),
      query: hasQuery ? text : undefined,
      host: address && !feeds.some((f) => f.site_url.includes(address.host)) ? address : null,
    };
    return base;
  }, [scope, canListen, hasQuery, data, words, feeds, categories, text, found, followedUrls]);

  const groups: Group[] = useMemo(() => buildGroups(inputs), [inputs]);
  const rows = useMemo(() => flatRows(groups), [groups]);
  const counts = scopeCounts({
    storiesTotal: hasQuery ? data.storiesTotal : 0,
    booksTotal: hasQuery ? data.booksTotal : 0,
    episodesTotal: hasQuery ? data.episodesTotal : 0,
    videosTotal: hasQuery ? data.videosTotal : 0,
    feedRowCount: feedRowCount(inputs),
  });
  const totalResults = counts.stories + counts.feeds + counts.episodes + counts.videos + counts.books;
  const shownCount = scope === 'all' ? totalResults : counts[scope];

  // A new search starts on its first row, and a shorter list never leaves the pick past its end.
  const searchKey = `${query}|${scope}`;
  const [seenSearchKey, setSeenSearchKey] = useState(searchKey);
  if (seenSearchKey !== searchKey) {
    setSeenSearchKey(searchKey);
    setSelected(0);
  }
  const selected = Math.min(selectedRaw, Math.max(rows.length - 1, 0));

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[data-on="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected, rows]);

  const current: Row | undefined = rows[selected];

  const toast = (message: string) => useToastsStore.getState().push({ message });

  const saveView = async () => {
    const name = viewName.trim();
    if (!name || !query.trim()) return;
    try {
      const view = await useViewsStore.getState().createView(name, query.trim());
      setNaming(false);
      useToastsStore.getState().push({
        message: `Saved the view ${view.name}`,
        actionLabel: 'Open',
        onAction: () => useEntriesStore.getState().setFilter({ feedId: null, categoryId: null, starred: false, status: 'all', mediaType: 'all', viewId: view.id, viewQuery: view.query }),
      });
    } catch {
      toast('Could not save the view');
    }
  };

  const follow = useCallback(
    async (url: string, title: string) => {
      if (follows[url] === 'busy' || follows[url] === 'done') return;
      setFollows((f) => ({ ...f, [url]: 'busy' }));
      try {
        const folder = categories[0];
        await useFeedsStore.getState().createFeed({ feed_url: url, ...(folder ? { category_id: folder.id } : {}) });
        setFollows((f) => ({ ...f, [url]: 'done' }));
        toast(`Following ${title}`);
      } catch {
        setFollows((f) => ({ ...f, [url]: 'failed' }));
        toast(`Could not follow ${title}`);
      }
    },
    [categories, follows],
  );

  const runAction = useCallback(
    (action: ActionId) => {
      const stories = inputs.stories;
      if (stories.length === 0) return;
      if (action === 'mark-read') {
        void useEntriesStore.getState().markAllAsRead(stories.map((e) => e.id), undefined, stories);
        onClose();
      } else {
        const queued = queueEntries(stories);
        toast(queued === 0 ? 'Already in Up next' : `Added ${queued} ${queued === 1 ? 'story' : 'stories'} to Up next`);
        onClose();
      }
    },
    [inputs.stories, onClose],
  );

  const activate = useCallback(
    (row: Row, original = false) => {
      if (original) {
        const url = originalUrl(row);
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
        return;
      }
      switch (row.kind) {
        case 'entry':
          onSelectEntry(row.entry);
          onClose();
          break;
        case 'book':
          onOpenBook(row.book);
          onClose();
          break;
        case 'episode':
          playNow('episode', row.entry);
          onClose();
          break;
        case 'video':
          onOpenVideo(row.entry.id);
          onClose();
          break;
        case 'feed':
          onSelectFeed(row.feed.id);
          onClose();
          break;
        case 'folder':
          onSelectCategory(row.category.id);
          onClose();
          break;
        case 'found':
          void follow(row.url, row.title);
          break;
        case 'host': {
          const first = inputs.found[0];
          if (first) void follow(first.url, first.title);
          break;
        }
        case 'action':
          runAction(row.action);
          break;
        case 'more':
          setScope(row.scope);
          break;
        case 'youtube':
          onSearchYouTube(row.query);
          onClose();
          break;
      }
    },
    [follow, inputs.found, onClose, onOpenBook, onOpenVideo, onSearchYouTube, onSelectCategory, onSelectEntry, onSelectFeed, runAction],
  );

  // The keyboard. One window listener while open; it reads the latest state through a ref.
  const keysRef = useRef({ rows, selected, activate, runAction, onClose, hasStories: inputs.stories.length > 0 });
  useLayoutEffect(() => {
    keysRef.current = { rows, selected, activate, runAction, onClose, hasStories: inputs.stories.length > 0 };
  });
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const k = keysRef.current;
      const target = e.target as HTMLElement | null;
      const onControl = closestOf(target, 'button, a, [role="button"]') !== null && target?.tagName !== 'INPUT';
      // The view's name field and the filter selects keep their own keys (typing, Enter to save, arrows to choose).
      if (closestOf(target, '.sp-name')) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setNaming(false);
        }
        return;
      }
      if (target?.tagName === 'SELECT' && e.key !== 'Escape') return;
      switch (e.key) {
        case 'Escape':
          e.preventDefault();
          e.stopPropagation();
          k.onClose();
          break;
        case 'ArrowDown':
          e.preventDefault();
          setSelected((i) => Math.min(i + 1, Math.max(k.rows.length - 1, 0)));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setSelected((i) => Math.max(i - 1, 0));
          break;
        case 'Tab':
          e.preventDefault();
          setScope((s) => stepScope(s, e.shiftKey ? -1 : 1));
          break;
        case 'Enter': {
          if (onControl) return;
          e.preventDefault();
          if (e.shiftKey) {
            if (k.hasStories) k.runAction('mark-read');
            return;
          }
          const row = k.rows[k.selected];
          if (row) k.activate(row, e.metaKey || e.ctrlKey);
          break;
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const reading = mediaType === 'books';
  const windowCopy = reading
    ? 'Books are found by title and author; their text is not searched'
    : retentionDays
      ? `Searching the last ${retentionDays} days kept on your server`
      : 'Searching what your server keeps';

  const statusOf = (entry: Entry) => {
    return isReadLater(entry.id) ? 'Read later' : entry.status === 'unread' ? 'Unread' : 'Read';
  };
  const entryMeta = (entry: Entry) =>
    [entry.feed?.title ?? feedById.get(entry.feed_id)?.title, folderTitle(entry), ageOf(entry.published_at), statusOf(entry)]
      .filter(Boolean)
      .join(' · ');

  const mediaMeta = (entry: Entry, kind: 'episode' | 'video') =>
    [kind === 'episode' ? 'Episode' : 'Video', entry.feed?.title ?? feedById.get(entry.feed_id)?.title, ageOf(entry.published_at)]
      .filter(Boolean)
      .join(' · ');

  const renderRow = (row: Row, index: number): ReactNode => {
    const on = index === selected;
    const props = {
      type: 'button' as const,
      className: `sp-r${on ? ' on' : ''}`,
      'data-on': on,
      'data-row': row.kind,
      onMouseMove: () => (selected === index ? undefined : setSelected(index)),
      onClick: () => activate(row),
    };
    const enterHint = on ? <span className="sp-k">↵</span> : <span />;

    switch (row.kind) {
      case 'entry': {
        const feed = row.entry.feed ?? feedById.get(row.entry.feed_id);
        return (
          <button key={row.key} {...props} data-entry-id={row.entry.id}>
            {feed ? <FeedFav feed={feed} /> : <LetterFav label={row.entry.title} />}
            <span>
              <b>
                <Marked text={row.entry.title} terms={terms} />
              </b>
              <RowNote entry={row.entry} terms={terms} meta={entryMeta(row.entry)} />
            </span>
            {enterHint}
          </button>
        );
      }
      case 'episode':
      case 'video': {
        const feed = row.entry.feed ?? feedById.get(row.entry.feed_id);
        return (
          <button key={row.key} {...props} data-entry-id={row.entry.id}>
            {feed ? <FeedFav feed={feed} /> : <LetterFav label={row.entry.title} />}
            <span>
              <b>
                <Marked text={row.entry.title} terms={terms} />
              </b>
              <RowNote entry={row.entry} terms={terms} meta={mediaMeta(row.entry, row.kind)} />
            </span>
            {enterHint}
          </button>
        );
      }
      case 'book':
        return (
          <button key={row.key} {...props}>
            <Icon name="books" />
            <span>
              <b>
                <Marked text={row.book.title} terms={terms} />
              </b>
              <small>
                Book{row.book.author ? ' · ' : ''}
                <Marked text={row.book.author} terms={terms} />
              </small>
            </span>
            {enterHint}
          </button>
        );
      case 'feed':
        return (
          <button key={row.key} {...props}>
            <FeedFav feed={row.feed} />
            <span>
              <b>
                <Marked text={row.feed.title} terms={terms} />
              </b>
              <small>Feed · {row.feed.category?.title ?? 'No folder'} · following</small>
            </span>
            {enterHint}
          </button>
        );
      case 'folder':
        return (
          <button key={row.key} {...props}>
            <Icon name="folder" />
            <span>
              <b>
                <Marked text={row.category.title} terms={terms} />
              </b>
              <small>Folder · {feeds.filter((f) => f.category?.id === row.category.id).length} feeds</small>
            </span>
            {enterHint}
          </button>
        );
      case 'found': {
        const state = follows[row.url];
        return (
          <button key={row.key} {...props} data-follow={state ?? 'idle'}>
            <Icon name="feeds" />
            <span>
              <b>{row.title}</b>
              <small>{row.url} · not followed</small>
            </span>
            <span className="sp-follow">
              {state === 'busy' ? 'Following…' : state === 'done' ? 'Following' : state === 'failed' ? 'Try again' : 'Follow'}
            </span>
          </button>
        );
      }
      case 'host':
        return (
          <button key={row.key} {...props}>
            <Icon name="follow" />
            <span>
              <b>Follow {row.host}</b>
              <small>
                {looking
                  ? 'Looking for feeds…'
                  : inputs.found.length > 0
                    ? `${inputs.found.length} ${inputs.found.length === 1 ? 'feed' : 'feeds'} found`
                    : 'No feed found at this address'}
              </small>
            </span>
            <span />
          </button>
        );
      case 'youtube':
        return (
          <button key={row.key} {...props} data-testid="search-youtube">
            <Icon name="watch" />
            <span>
              <b>Search YouTube for “{row.query}”</b>
              <small>Its own results; opening one follows nothing</small>
            </span>
            {enterHint}
          </button>
        );
      case 'more':
        return (
          <button key={row.key} {...props}>
            <Icon name="search" />
            <span>
              <b>{row.label}</b>
              <small>Open the {SCOPES.find((x) => x.id === row.scope)?.label.toLowerCase()} tab</small>
            </span>
            {enterHint}
          </button>
        );
      case 'action':
        return (
          <button key={row.key} {...props}>
            <Icon name={row.action === 'mark-read' ? 'markallread' : 'listen'} />
            <span>
              <b>{row.action === 'mark-read' ? `Mark all ${row.count} results read` : `Listen to the ${row.count} stories`}</b>
              <small>{row.action === 'mark-read' ? 'Undo for 8 seconds' : 'Adds them to Up next'}</small>
            </span>
            {row.action === 'mark-read' ? <span className="sp-k">⇧↵</span> : <span />}
          </button>
        );
    }
  };

  const renderPreview = (row: Row | undefined): ReactNode => {
    if (!row) {
      return <div className="sp-hint">Pick a result to see it here.</div>;
    }
    if (row.kind === 'entry') {
      const entry = row.entry;
      const feed = entry.feed ?? feedById.get(entry.feed_id);
      const text = htmlToText(entry.content || '');
      const body = snippetAround(text, terms);
      const saved = isReadLater(entry.id);
      const meta = [feed?.title, entry.author, ageOf(entry.published_at), entry.reading_time ? `${entry.reading_time} min` : '']
        .filter(Boolean)
        .join(' · ');
      return (
        <>
          <div className="sp-hero" style={entry.image_url ? { backgroundImage: `url("${entry.image_url}")` } : undefined} />
          <div className="sp-meta">{meta}</div>
          <div className="sp-ptitle">
            <Marked text={entry.title} terms={terms} />
          </div>
          {body ? (
            <p className="sp-pbody">
              <Marked text={body} terms={terms} />
            </p>
          ) : null}
          <span className="sp-grow" />
          <div className="sp-pas">
            <button type="button" className="sp-pa p" onClick={() => activate(row)}>
              Open
            </button>
            {row.kind === 'entry' && canListen ? (
              <button
                type="button"
                className="sp-pa"
                onClick={() => {
                  const n = queueEntries([entry]);
                  toast(n === 0 ? 'Already in Up next' : 'Added to Up next');
                }}
              >
                Listen
              </button>
            ) : null}
            <button type="button" className="sp-pa" aria-pressed={saved} onClick={() => void toggleReadLater(entry)}>
              Read later
            </button>
          </div>
        </>
      );
    }
    if (row.kind === 'episode' || row.kind === 'video') {
      const entry = row.entry;
      const feed = entry.feed ?? feedById.get(entry.feed_id);
      const body = snippetAround(htmlToText(entry.content || ''), terms);
      return (
        <>
          <div className="sp-hero" style={entry.image_url ? { backgroundImage: `url("${entry.image_url}")` } : undefined}>
            {entry.image_url ? null : <LineIcon name={row.kind === 'episode' ? 'listen' : 'watch'} size={40} />}
          </div>
          <div className="sp-meta">{[row.kind === 'episode' ? 'Episode' : 'Video', feed?.title, ageOf(entry.published_at)].filter(Boolean).join(' · ')}</div>
          <div className="sp-ptitle">
            <Marked text={entry.title} terms={terms} />
          </div>
          {body ? (
            <p className="sp-pbody">
              <Marked text={body} terms={terms} />
            </p>
          ) : null}
          <span className="sp-grow" />
          <div className="sp-pas">
            <button type="button" className="sp-pa p" onClick={() => activate(row)}>
              {row.kind === 'episode' ? 'Play' : 'Open'}
            </button>
            {row.kind === 'episode' ? (
              <>
              <button
                type="button"
                className="sp-pa"
                onClick={() => {
                  enqueue('episode', entry, 'next');
                  toast('Plays next');
                }}
              >
                Play next
              </button>
              <button
                type="button"
                className="sp-pa"
                onClick={() => {
                  enqueue('episode', entry, 'last');
                  toast('Added to the end of Up next');
                }}
              >
                Play last
              </button>
              </>
            ) : (
              <button
                type="button"
                className="sp-pa"
                onClick={() => {
                  enqueue('video', entry, 'last');
                  toast('Added to Watch later');
                }}
              >
                Watch later
              </button>
            )}
          </div>
        </>
      );
    }
    if (row.kind === 'book') {
      const book = row.book;
      return (
        <>
          <div className="sp-hero">
            <LineIcon name="books" size={40} />
          </div>
          <div className="sp-meta">Book{book.author ? ` · ${book.author}` : ''}</div>
          <div className="sp-ptitle">
            <Marked text={book.title} terms={terms} />
          </div>
          {book.description ? (
            <p className="sp-pbody">
              <Marked text={snippetAround(htmlToText(book.description), terms)} terms={terms} />
            </p>
          ) : null}
          <span className="sp-grow" />
          <div className="sp-pas">
            <button type="button" className="sp-pa p" onClick={() => activate(row)}>
              Open
            </button>
          </div>
        </>
      );
    }
    if (row.kind === 'youtube') {
      return (
        <>
          <div className="sp-hero">
            <LineIcon name="watch" size={40} />
          </div>
          <div className="sp-ptitle">Search YouTube</div>
          <p className="sp-pbody">Looks for “{row.query}” in YouTube's own catalogue. A result opens in Watch and plays without following its channel; Follow is one click.</p>
          <span className="sp-grow" />
          <div className="sp-pas">
            <button type="button" className="sp-pa p" onClick={() => activate(row)}>
              Search
            </button>
          </div>
        </>
      );
    }
    if (row.kind === 'more') {
      return <div className="sp-hint">{row.label}: press Enter to see them all.</div>;
    }
    if (row.kind === 'action') {
      return (
        <>
          <div className="sp-ptitle">{row.action === 'mark-read' ? `Mark ${row.count} results read` : `Listen to ${row.count} stories`}</div>
          <p className="sp-pbody">
            {row.action === 'mark-read'
              ? 'They are marked read at once. Undo stays for 8 seconds.'
              : 'They join Up next in the order shown, and the first one starts if nothing is playing.'}
          </p>
        </>
      );
    }
    const title = row.kind === 'feed' ? row.feed.title : row.kind === 'folder' ? row.category.title : row.kind === 'found' ? row.title : row.host;
    const sub =
      row.kind === 'feed'
        ? row.feed.site_url
        : row.kind === 'folder'
          ? `${feeds.filter((f) => f.category?.id === row.category.id).length} feeds in this folder`
          : row.kind === 'found'
            ? row.url
            : row.url;
    return (
      <>
        <div className="sp-hero">
          <LineIcon name={row.kind === 'folder' ? 'folder' : 'feeds'} size={40} />
        </div>
        <div className="sp-meta">{row.kind === 'folder' ? 'Folder' : row.kind === 'feed' ? 'Feed · following' : 'Feed · not followed'}</div>
        <div className="sp-ptitle">
          <Marked text={title} terms={terms} />
        </div>
        <p className="sp-pbody">{sub}</p>
        <span className="sp-grow" />
        <div className="sp-pas">
          <button type="button" className="sp-pa p" onClick={() => activate(row)}>
            {row.kind === 'found' || row.kind === 'host' ? 'Follow' : 'Open'}
          </button>
        </div>
      </>
    );
  };

  let flatIndex = 0;
  const hasResults = rows.some((r) => r.kind !== 'youtube');
  const results = (
    <div className="sp-res" ref={listRef} role="listbox" aria-label="Results">
      {!hasQuery ? (
        <div className="sp-hint">Search stories, episodes, videos, feeds and books.</div>
      ) : !hasResults && (loading || looking) ? (
        Array.from({ length: 5 }, (_, i) => (
          <div className="sp-skel" key={i} aria-hidden="true">
            <i />
            <i />
          </div>
        ))
      ) : (
        <>
          {/* The YouTube offer is a way out, not a result: with nothing found the palette still says so above it. */}
          {!hasResults ? (
            <div className="sp-empty">
              <EmptyState kind="search" scene="drawer" title={`Nothing matches “${query.trim()}”`} testId="empty-search">
                Try fewer words, or a different spelling.
              </EmptyState>
            </div>
          ) : null}
          {groups.map((group) => (
            <div key={group.id} role="group" aria-label={group.label} style={{ display: 'contents' }}>
              <div className="sp-gh">{group.label}</div>
              {group.rows.map((row) => renderRow(row, flatIndex++))}
            </div>
          ))}
        </>
      )}
    </div>
  );

  const body = (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Search"
      data-testid="search-palette"
      className={`sp-pal${isMobile ? ' phone' : ''}`}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="sp-srch">
        {isMobile ? (
          <button type="button" className="sp-back" aria-label="Close search" onClick={onClose}>
            <LineIcon name="back" inherit size={22} aria-hidden="true" />
          </button>
        ) : (
          <LineIcon name="search" size={22} />
        )}
        <input
          ref={inputRef}
          className="sp-input"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search stories, episodes, videos, feeds, books…"
          aria-label="Search"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="search"
        />
        {hasQuery ? (
          <span className="sp-count" aria-live="polite">
            {loading && rows.length === 0 ? 'Searching…' : `${shownCount} ${shownCount === 1 ? 'result' : 'results'}`}
          </span>
        ) : null}
        {isMobile ? null : <span className="sp-kb">esc</span>}
      </div>

      <div className="sp-scopes" role="group" aria-label="Search in">
        {SCOPES.map((s) => (
          <button key={s.id} type="button" className="sp-sc" aria-pressed={scope === s.id} onClick={() => setScope(s.id)}>
            {s.label}
            {s.id !== 'all' && hasQuery ? <span>{counts[s.id]}</span> : null}
          </button>
        ))}
      </div>

      <div className="sp-filters" role="group" aria-label="Filters">
        <button type="button" className="sp-sc" aria-pressed={parsed.unread} onClick={() => setQuery(withUnread(query, !parsed.unread))}>
          Unread
        </button>
        <button type="button" className="sp-sc" aria-pressed={parsed.later} onClick={() => setQuery(withLater(query, !parsed.later))}>
          Read later
        </button>
        <span className="sp-selw">
        <select
          className="sp-sc sp-sel"
          aria-label="Date"
          data-active={parsed.afterHours !== null}
          value={DATE_CHOICES.find((c) => c.token && afterHours(c.token) === parsed.afterHours)?.id ?? (parsed.afterHours === null ? 'any' : 'custom')}
          onChange={(e) => setQuery(withAfter(query, DATE_CHOICES.find((c) => c.id === e.target.value)?.token ?? null))}
        >
          {DATE_CHOICES.map((c) => (
            <option key={c.id} value={c.id}>{c.id === 'any' ? 'Date' : c.label}</option>
          ))}
          {parsed.afterHours !== null && !DATE_CHOICES.some((c) => c.token && afterHours(c.token) === parsed.afterHours) ? <option value="custom">Custom</option> : null}
        </select>
        <LineIcon name="chevdown" size={12} className="sp-selc" aria-hidden="true" />
        </span>
        <span className="sp-selw">
        <select
          className="sp-sc sp-sel"
          aria-label="Folder"
          data-active={parsed.folderWord !== null}
          value={parsed.folderId}
          onChange={(e) => setQuery(withFolder(query, categories.find((c) => c.id === e.target.value)?.title ?? null))}
        >
          <option value="">Folder</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <LineIcon name="chevdown" size={12} className="sp-selc" aria-hidden="true" />
        </span>
        <span className="sp-selw">
        <select
          className="sp-sc sp-sel"
          aria-label="Feed"
          data-active={parsed.feedWord !== null}
          value={parsed.feedId}
          onChange={(e) => setQuery(withFeed(query, feeds.find((f) => f.id === e.target.value)?.title ?? null))}
        >
          <option value="">Feed</option>
          {feeds.filter(isArticleFeed).map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
        </select>
        <LineIcon name="chevdown" size={12} className="sp-selc" aria-hidden="true" />
        </span>
        <span className="sp-spacer" />
        <span className="sp-save">
        {naming ? (
          <form
            className="sp-name"
            onSubmit={(e) => {
              e.preventDefault();
              void saveView();
            }}
          >
            <input
              autoFocus
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              placeholder="Name this view"
              aria-label="View name"
            />
            <button type="submit" className="sp-sc" disabled={!viewName.trim()}>Save</button>
          </form>
        ) : (
          <button
            type="button"
            className="sp-sc"
            disabled={!hasQuery}
            onClick={() => {
              setViewName(text || suggestViewName(parsed));
              setNaming(true);
            }}
          >
            Save as view
          </button>
        )}
        </span>
      </div>

      <div className="sp-body">
        {results}
        <aside className="sp-prev" aria-label="Preview">
          {hasQuery ? renderPreview(current) : null}
        </aside>
      </div>

      <div className="sp-foot">
        <span className="sp-keys">
          <span className="sp-kb">↑</span>
          <span className="sp-kb">↓</span>move
        </span>
        <span className="sp-keys">
          <span className="sp-kb">↵</span>open
        </span>
        <span className="sp-keys">
          <span className="sp-kb">tab</span>scope
        </span>
        <span className="sp-keys">
          <span className="sp-kb">⌘↵</span>open original
        </span>
        <span style={{ flex: 1 }} />
        <span className="sp-win" data-testid="search-window">
          {windowCopy}
        </span>
      </div>
    </div>
  );

  return createPortal(
    isMobile ? (
      body
    ) : (
      <div className="sp-scrim" data-testid="search-backdrop" onMouseDown={onClose}>
        {body}
      </div>
    ),
    document.body,
  );
}
