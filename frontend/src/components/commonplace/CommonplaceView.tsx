/**
 * @file CommonplaceView.tsx
 * @description The Commonplace: every highlight the reader kept, from books and from stories, in one place. A bar filters (All, Books, Stories; a colour; a search over the quote, the note, the source and the chapter) and orders (newest first, or by source); the highlights are grouped under their book or their story's feed, each on its marker colour with its note, chapter or story, and each opens its source at the highlight (a book at its page, a story scrolled to the passage). Export writes Markdown for everything shown, or for one source. A highlight that waits in the offline queue says "Waiting to sync". Two ways in: the Books pane's Highlights row and the Feeds pane's.
 * Used by: BooksView (the Highlights view of the Books stage).
 */
import { displayChapter } from '@/lib/chapter-label';
import { useDeferredValue, useMemo, useState } from 'react';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { PhoneSheet } from '@/components/shell/mobile/PhoneSheet';
import { LineIcon } from '@/icons/LineIcon';
import { EmptyState } from '@/components/ui/EmptyState';
import { FeedIcon } from '@/components/feeds/FeedIcon';
import { BookCover } from '@/components/books/BookCover';
import { HIGHLIGHT_FAVOURITES, markColor } from '@/lib/book-highlights';
import { NO_FILTER, commonplaceMarkdown, countLine, filterItems, groupItems, isFiltered, type CommonplaceGroup, type CommonplaceItem, type CommonplaceKind } from '@/lib/commonplace';
import { exportFileName } from '@/lib/highlights-markdown';
import { api } from '@/api/client';
import { useCommonplaceItems } from '@/hooks/useCommonplaceItems';
import { usePendingKeep } from '@/hooks/usePendingKeep';
import { useArticleHighlightsStore } from '@/stores/articleHighlights';
import { useBooksStore } from '@/stores/books';
import { useCommonplaceStore } from '@/stores/commonplace';
import { useEntriesStore } from '@/stores/entries';
import { useToastsStore } from '@/stores/toasts';
import type { Book } from '@/types/api';
import '@/components/books/books.css';
import './commonplace.css';

/** Saves text as a file the reader keeps. */
function downloadMarkdown(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const KINDS: { id: CommonplaceKind; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'books', label: 'Books' },
  { id: 'articles', label: 'Stories' },
];

const formatDate = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

/** Opens a story and scrolls to the passage; the story's reader reads the focus when its text is drawn. */
async function openStory(entryId: string, highlightId: string) {
  try {
    const entry = await api.getEntry(entryId);
    useArticleHighlightsStore.getState().setFocus({ entryId, id: highlightId });
    const store = useEntriesStore.getState();
    // The reader shows over the story lists, not over the Books stage: go to the story's feed first.
    store.setFilter({ mediaType: 'all', feedId: entry.feed_id, categoryId: null, starred: false, status: 'all', searchQuery: '' });
    store.selectEntry(entry);
  } catch {
    useToastsStore.getState().push({ message: 'That story is no longer on the server', durationMs: 3000 });
  }
}

function Card({ item, book, waiting }: { item: CommonplaceItem; book?: Book; waiting: boolean }) {
  const date = formatDate(item.created_at);
  const open = () => {
    if (item.kind === 'book' && book && item.cfi) useBooksStore.getState().openReaderAt(book, item.cfi);
    else if (item.entryId) void openStory(item.entryId, item.id);
  };
  const remove = () => {
    if (item.kind === 'book' && item.bookId) void useBooksStore.getState().deleteHighlight(item.bookId, item.id).catch(() => {});
    else if (item.entryId) useArticleHighlightsStore.getState().remove(item.entryId, item.id);
  };
  const where = item.kind === 'book' ? displayChapter(item.chapter ?? '') : item.story?.title;
  return (
    <div className="bk-hlcard" data-testid="commonplace-highlight" data-kind={item.kind} data-hue={item.hue}>
      <blockquote style={{ ['--hl' as string]: markColor(item.color) }}>
        <mark>{item.text}</mark>
      </blockquote>
      {item.note ? (
        <div className="note" data-testid="highlight-note">
          {item.note}
        </div>
      ) : null}
      <div className="meta">
        {where ? <span className="chn cp-where" title={where}>{where}</span> : null}
        <span className="bk-swatch" style={{ ['--hl-stroke' as string]: `var(--hue-${item.hue}-stroke)` }} aria-hidden="true" />
        <span>{item.hue}</span>
        {date ? <span className="cp-date">· {date}</span> : null}
        <span className="sp" />
        {waiting ? <span className="cp-wait">Waiting to sync</span> : null}
        <button type="button" className="bk-hlrm" onClick={open} aria-label={item.kind === 'book' ? 'Open the book at this highlight' : 'Open the story at this highlight'}>
          Open
        </button>
        <button type="button" className="bk-hlrm" onClick={remove} aria-label="Remove highlight">
          Remove
        </button>
      </div>
    </div>
  );
}

function GroupHead({ group, book, onExport }: { group: CommonplaceGroup; book?: Book; onExport: () => void }) {
  const n = group.items.length;
  const count = `${n} ${n === 1 ? 'highlight' : 'highlights'}`;
  const body = (
    <>
      {group.kind === 'book' && book ? (
        <div className="bk-cover sm" style={{ width: 28 }}>
          <BookCover book={book} rounded="none" fallbackTitle={false} />
        </div>
      ) : (
        <span className="cp-feed">{group.id ? <FeedIcon feedId={group.id} size={22} /> : <LineIcon name="feeds" size={18} aria-hidden="true" />}</span>
      )}
      <div>
        <b>{group.title}</b>
        <br />
        <span>
          {group.creator ? `${group.creator} · ` : ''}
          {count}
        </span>
      </div>
    </>
  );
  return (
    <div className="bk-hlrow">
      {group.kind === 'book' && book ? (
        <button type="button" className="bk-hlhead" onClick={() => useBooksStore.getState().openReader(book)}>
          {body}
        </button>
      ) : (
        <div className="bk-hlhead cp-static">{body}</div>
      )}
      <button type="button" className="bk-hlexp icon" aria-label={`Export highlights of ${group.title}`} title="Export as Markdown" data-testid="export-group-highlights" onClick={onExport}>
        <LineIcon name="download" inherit size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

export function CommonplaceView({ books }: { books: Book[] }) {
  const { items, loaded } = useCommonplaceItems(books);
  const pending = usePendingKeep();
  const kind = useCommonplaceStore((s) => s.kind);
  const hue = useCommonplaceStore((s) => s.hue);
  const query = useCommonplaceStore((s) => s.query);
  const sort = useCommonplaceStore((s) => s.sort);
  const set = useCommonplaceStore.getState();
  const deferred = useDeferredValue(query);
  const filter = useMemo(() => ({ ...NO_FILTER, kind, hue, query: deferred }), [kind, hue, deferred]);
  const shown = useMemo(() => filterItems(items, filter), [items, filter]);
  const groups = useMemo(() => groupItems(shown, sort), [shown, sort]);
  const bookById = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);
  const filtered = isFiltered(filter);
  const phone = useIsMobile();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [moreEl, setMoreEl] = useState<HTMLButtonElement | null>(null);
  const [moreAt, setMoreAt] = useState<{ x: number; y: number } | null>(null);

  if (loaded && items.length === 0) {
    return (
      <div className="bk-body">
        <div className="bk-empty bk-empty-full">
          <EmptyState kind="library" scene="highlighter" title="No highlights yet" testId="empty-highlights" className="w-full max-w-sm">
            Select text in a story or a book and pick a colour to keep a passage here.
          </EmptyState>
        </div>
      </div>
    );
  }

  const exportGroups = (list: CommonplaceGroup[], name?: string) => {
    const md = commonplaceMarkdown(list, name ?? 'Highlights');
    if (md) downloadMarkdown(exportFileName(name), md);
  };

  return (
    <div className="bk-body cp" data-testid="highlights-view">
      <div className="cp-bar" data-compact={phone ? '' : undefined}>
      {phone ? (
        <>
          <div className="cp-row cp-compact">
          <label className="cp-search">
            <LineIcon name="search" size={15} aria-hidden="true" />
            <input type="search" aria-label="Search highlights and notes" placeholder="Search highlights and notes" value={query} onChange={(e) => set.setQuery(e.target.value)} />
          </label>
            <button type="button" className="bk-pill cp-filter" aria-haspopup="dialog" aria-expanded={sheetOpen} aria-label={filtered ? 'Filter and order, a filter is on' : 'Filter and order'} data-testid="commonplace-filter" data-on={filtered ? '' : undefined} onClick={() => setSheetOpen(true)}>
              <LineIcon name="filter" inherit size={15} aria-hidden="true" />
              Filter
            </button>
            <button
              ref={setMoreEl}
              type="button"
              className="bk-hlexp icon"
              aria-label="More"
              aria-haspopup="menu"
              aria-expanded={moreAt !== null}
              data-testid="commonplace-more"
              onClick={() => {
                if (moreAt) return setMoreAt(null);
                const r = moreEl?.getBoundingClientRect();
                if (r) setMoreAt({ x: r.right, y: r.bottom + 6 });
              }}
            >
              <LineIcon name="more" inherit size={16} aria-hidden="true" />
            </button>
          </div>
          {moreAt ? (
            <Menu
              nodes={[{ type: 'item', id: 'export-all', label: filtered ? `Export ${shown.length} as Markdown` : 'Export all as Markdown', icon: <LineIcon name="download" size={16} />, disabled: shown.length === 0, onSelect: () => exportGroups(groups, filtered ? 'Highlights (filtered)' : undefined) } satisfies MenuNode]}
              ariaLabel="More"
              x={moreAt.x}
              y={moreAt.y}
              restoreFocus={moreEl}
              toggleAnchor={moreEl}
              onClose={() => setMoreAt(null)}
            />
          ) : null}
          <PhoneSheet open={sheetOpen} onClose={() => setSheetOpen(false)} label="Filter highlights">
            <div className="cp-sheet" data-testid="commonplace-sheet">
              <h3>Show highlights from</h3>
              <div className="cp-seg" role="group" aria-label="Show highlights from">
            {KINDS.map((k) => (
              <button key={k.id} type="button" className="bk-pill" aria-pressed={kind === k.id} data-testid={`commonplace-${k.id}`} onClick={() => set.setKind(k.id)}>
                {k.label}
              </button>
            ))}
          </div>
              <h3>Colour</h3>
              <div className="cp-hues" role="group" aria-label="Colour">
            {HIGHLIGHT_FAVOURITES.map((h) => (
              <button key={h} type="button" className="cp-hue" aria-pressed={hue === h} aria-label={`${h} highlights only`} title={h} data-hue={h} onClick={() => set.setHue(hue === h ? null : h)}>
                <i style={{ background: `var(--hue-${h}-stroke)` }} />
              </button>
            ))}
          </div>
              <h3>Order</h3>
              <button type="button" className="bk-pill" aria-label={sort === 'newest' ? 'Ordered newest first; order by source' : 'Ordered by source; order newest first'} data-testid="commonplace-sort" onClick={() => set.setSort(sort === 'newest' ? 'source' : 'newest')}>
            {sort === 'newest' ? 'Newest first' : 'By source'}
          </button>
            </div>
          </PhoneSheet>
        </>
      ) : (
        <>
        <div className="cp-row">
          <div className="cp-seg" role="group" aria-label="Show highlights from">
            {KINDS.map((k) => (
              <button key={k.id} type="button" className="bk-pill" aria-pressed={kind === k.id} data-testid={`commonplace-${k.id}`} onClick={() => set.setKind(k.id)}>
                {k.label}
              </button>
            ))}
          </div>
          <div className="cp-hues" role="group" aria-label="Colour">
            {HIGHLIGHT_FAVOURITES.map((h) => (
              <button key={h} type="button" className="cp-hue" aria-pressed={hue === h} aria-label={`${h} highlights only`} title={h} data-hue={h} onClick={() => set.setHue(hue === h ? null : h)}>
                <i style={{ background: `var(--hue-${h}-stroke)` }} />
              </button>
            ))}
          </div>
        </div>
        <div className="cp-row">
          <label className="cp-search">
            <LineIcon name="search" size={15} aria-hidden="true" />
            <input type="search" aria-label="Search highlights and notes" placeholder="Search highlights and notes" value={query} onChange={(e) => set.setQuery(e.target.value)} />
          </label>
          <button type="button" className="bk-pill" aria-label={sort === 'newest' ? 'Ordered newest first; order by source' : 'Ordered by source; order newest first'} data-testid="commonplace-sort" onClick={() => set.setSort(sort === 'newest' ? 'source' : 'newest')}>
            {sort === 'newest' ? 'Newest first' : 'By source'}
          </button>
          <button type="button" className="bk-hlexp" data-testid="export-all-highlights" disabled={shown.length === 0} onClick={() => exportGroups(groups, filtered ? 'Highlights (filtered)' : undefined)}>
            <LineIcon name="download" inherit size={15} aria-hidden="true" />
            {filtered ? `Export ${shown.length}` : 'Export all'}
          </button>
        </div>
        </>
      )}
        <div className="bk-hlbar" aria-live="polite">
          <span data-testid="commonplace-count">{loaded || items.length > 0 ? countLine(shown, groups) : 'Loading highlights'}</span>
          {filtered ? (
            <button type="button" className="bk-hlrm" onClick={() => set.clear()}>
              Clear filters
            </button>
          ) : null}
        </div>
      </div>
      {loaded && shown.length === 0 ? <p className="cp-none">Nothing matches. Try another word or colour.</p> : null}
      {groups.map((group) => (
        <section key={group.key} className="bk-hlbook" aria-label={group.title}>
          <GroupHead group={group} book={group.kind === 'book' ? bookById.get(group.id) : undefined} onExport={() => exportGroups([group], group.title)} />
          {group.items.map((item) => (
            <Card key={item.key} item={item} book={item.bookId ? bookById.get(item.bookId) : undefined} waiting={pending.has(item.id)} />
          ))}
        </section>
      ))}
    </div>
  );
}
