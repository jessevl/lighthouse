/**
 * @file panes.tsx
 * @description The panes of the rail sections that have one. Feeds: "Follow a site", the rows All feeds (the unread count) and Read later, then Pinned feeds, then Folders with their hue and a quiet unread count, expandable to their feeds; the foot holds Manage feeds and the offline switch. Books holds `BooksPaneRows` over the same foot, without Manage feeds.
 * Used by: DesktopShell, FloatingPane.
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { useShallow } from 'zustand/react/shallow';
import { useEffectiveOfflineState } from '@/hooks/useEffectiveOfflineState';
import { hueVar } from '@frameer/lib/hues';
import { FeedIcon } from '@/components/feeds/FeedIcon';
import { BooksPaneRows } from '@/components/books/BooksPaneParts';
import { orderedFolderIds, useArticleFeeds, useFeedsStore } from '@/stores/feeds';
import { useEntriesStore } from '@/stores/entries';
import type { AddFeedTab } from '@/hooks/useShellModals';
import { useFeedHue, useFolderHue } from '@/stores/hues';
import { anchorFromEvent, useMenusStore } from '@/stores/menus';
import { KEYS } from '@/lib/storage-keys';
import { PINNED_FEEDS_CHANGED, readPinnedFeeds } from '@/lib/pinned-feeds';
import type { ViewSelection } from '@/hooks/useViewNavigation';
import type { Category, Feed } from '@/types/api';
import { PaneFrame, PaneRow, PaneSection } from './PaneParts';
import { PhoneSheet } from './mobile/PhoneSheet';
import { useDragOrganize, useDragStore, useIsCarried, type DragPayload } from './useDragOrganize';
import { useFeedsViewStore } from '@/stores/feedsView';
import { useIsMobile } from '@frameer/shell/useShellMode';
import './drag.css';
import './delight.css';
import { useNewCounts } from './useNewCounts';
import { classifyFeedHealth } from '@/lib/feed-health';
import { useViewsStore } from '@/stores/views';
import { useReadLaterCount } from '@/lib/read-later';
import { useHighlightCount } from '@/hooks/useHighlightCount';
import { useBooksStore } from '@/stores/books';
import { useCommonplaceStore } from '@/stores/commonplace';
import { ROW_ICON, SECTION_SELECTION, ROW_LABEL, READING_LIST, currentReadingRow, selectionForRow, totalUnread, type ReadingRowId } from './paneModel';
import { useOfflineToggle } from './useOfflineToggle';

export interface PaneActions {
  onSelectView: (view: ViewSelection) => void;
  onAddFeed: (categoryId?: string, tab?: AddFeedTab) => void;
  onEditFeed: (feed: Feed) => void;
  onManageFeeds: () => void;
}

const MAX_PINNED = 10;

/** Pinned feed ids, kept in localStorage under KEYS.pinnedFeeds. */
function usePinnedFeeds() {
  const [ids, setIds] = useState<string[]>(readPinnedFeeds);
  // The feed menu pins and unpins through lib/pinned-feeds; follow it.
  useEffect(() => {
    const sync = () => setIds(readPinnedFeeds());
    window.addEventListener(PINNED_FEEDS_CHANGED, sync);
    return () => window.removeEventListener(PINNED_FEEDS_CHANGED, sync);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(KEYS.pinnedFeeds, JSON.stringify(ids));
    } catch {
      // storage unavailable: the pins last for this session only
    }
  }, [ids]);
  const toggle = useCallback((feedId: string) => setIds((prev) => (prev.includes(feedId) ? prev.filter((id) => id !== feedId) : [...prev, feedId])), []);
  return { ids, toggle };
}

/** The foot every pane shares: optional Feeds row and the offline switch. */
function PaneFoot({ actions, showFeeds }: { actions: PaneActions; showFeeds: boolean }) {
  const { offline, toggle } = useOfflineToggle(actions.onSelectView);
  const feedsOpen = useEntriesStore((s) => s.mediaType === 'feeds');
  return (
    <>
      {showFeeds && !offline ? <PaneRow label="Manage feeds" icon="managefeeds" current={feedsOpen} onClick={actions.onManageFeeds} /> : null}
      <PaneRow label={offline ? 'Back online' : 'Go offline'} icon="offlinemode" onClick={toggle} title={offline ? 'Leave offline mode' : 'Read only what is saved on this device'} />
    </>
  );
}

function FeedFav({ feed, small }: { feed: Feed; small?: boolean }) {
  // The feed's hue rings its favicon.
  const hue = useFeedHue(feed.id);
  return (
    <span className={`lh-fav${small ? ' sm' : ''}`} data-hue={hue} style={{ background: hueVar(hue, 'fill'), boxShadow: `0 0 0 1.5px ${hueVar(hue, 'stroke')}` }}>
      <FeedIcon feedId={feed.id} iconId={feed.icon?.icon_id} size={small ? 16 : 18} />
    </span>
  );
}

function FeedRow({ feed, unread, current, sub, pinned, onSelect, onTogglePin, onDragStart }: {
  feed: Feed;
  unread: number;
  current: boolean;
  sub?: boolean;
  pinned: boolean;
  onSelect: () => void;
  onTogglePin: () => void;
  onDragStart: (event: React.PointerEvent) => void;
}) {
  const carried = useIsCarried('feed', feed.id);
  return (
    <div className="lh-pr-wrap" data-ghost={carried ? 'true' : undefined} onPointerDown={onDragStart}>
      <PaneRow
        label={feed.title}
        icon={<FeedFav feed={feed} small={sub} />}
        count={unread}
        failing={classifyFeedHealth(feed).state === 'failing'}
        current={current}
        sub={sub}
        onClick={onSelect}
        onContextMenu={(event) => {
          event.preventDefault();
          useMenusStore.getState().openMenu({ kind: 'feed', feed, ...anchorFromEvent(event) });
        }}
      />
      <button type="button" className="lh-pin" onClick={onTogglePin} aria-label={pinned ? `Unpin ${feed.title}` : `Pin ${feed.title}`} title={pinned ? 'Unpin' : 'Pin to the top'}>
        {pinned ? <LineIcon name="unpin" size={13} /> : <LineIcon name="pin" size={13} />}
      </button>
    </div>
  );
}

function FolderRow({ category, feeds, unread, chip, current, expanded, onToggle, onSelect, onDragStart }: {
  category: Category;
  feeds: Feed[];
  unread: number;
  chip?: number;
  current: boolean;
  expanded: boolean;
  onToggle: () => void;
  onSelect: () => void;
  onDragStart: (event: React.PointerEvent) => void;
}) {
  const hue = useFolderHue(category.id);
  const carried = useIsCarried('folder', category.id);
  const dropping = useDragStore((s) => s.active?.kind === 'feed' && s.overFolder === category.id);
  const opening = useDragStore((s) => s.opening === category.id);
  const moveCategory = useFeedsStore((s) => s.moveCategory);
  return (
    <div
      className="lh-pr-wrap"
      data-ghost={carried ? 'true' : undefined}
      data-drop={dropping ? 'true' : undefined}
      onPointerDown={onDragStart}
      onKeyDown={(event) => {
        // ⌥↑/⌥↓ move the folder; the focus follows it to its new place.
        if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
        event.preventDefault();
        void moveCategory(category.id, event.key === 'ArrowUp' ? -1 : 1)
          .catch(() => {})
          .then(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-folder-block="${category.id}"] .lh-pr`)?.focus()));
      }}
    >
      {feeds.length > 0 ? (
        <button type="button" className="lh-chev-btn" data-open={expanded} aria-expanded={expanded} aria-label={`${expanded ? 'Collapse' : 'Expand'} ${category.title}`} onClick={onToggle}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      ) : (
        // Same box as the chevron, so an empty folder's row sits exactly where the others do.
        <span className="lh-chev-btn" aria-hidden="true" />
      )}
      <PaneRow
        label={category.title}
        icon={<LineIcon name="folder" size={18} className="flex-shrink-0" style={current ? undefined : { color: hueVar(hue, 'stroke') }} />}
        count={unread}
        failing={feeds.filter((f) => classifyFeedHealth(f).state === 'failing').length}
        chip={chip}
        note={opening ? 'opens in 0.6 s' : undefined}
        current={current}
        onClick={onSelect}
        onContextMenu={(event) => {
          event.preventDefault();
          useMenusStore.getState().openMenu({ kind: 'folder', category, ...anchorFromEvent(event) });
        }}
      />
    </div>
  );
}

const NONE: string[] = [];

const GRIP = (
  <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true">
    <g fill="currentColor">
      <circle cx="2" cy="2" r="1.3" /><circle cx="6" cy="2" r="1.3" />
      <circle cx="2" cy="7" r="1.3" /><circle cx="6" cy="7" r="1.3" />
      <circle cx="2" cy="12" r="1.3" /><circle cx="6" cy="12" r="1.3" />
    </g>
  </svg>
);

/** The phone's Reorder mode: folders only, with grips and a lifted row. Feeds inside a folder stay A to Z. */
function FolderReorderSheet() {
  const open = useFeedsViewStore((s) => s.reorderOpen);
  const setOpen = useFeedsViewStore((s) => s.setReorderOpen);
  const categories = useFeedsStore((s) => s.categories);
  const moveCategory = useFeedsStore((s) => s.moveCategory);
  const startDrag = useDragOrganize({ isOpen: () => false, open: () => {} });
  const drag = useDragStore(useShallow((s) => ({ kind: s.active?.kind ?? null, carried: s.active?.ids ?? NONE, gap: s.gap })));
  const folders = orderedFolderIds(categories)
    .map((id) => categories.find((c) => c.id === id))
    .filter((c): c is Category => !!c);
  return (
    <PhoneSheet open={open} onClose={() => setOpen(false)} label="Reorder folders">
      <div className="lh-rord-head">
        <h2>Reorder folders</h2>
        <button type="button" className="lh-rord-done" onClick={() => setOpen(false)}>Done</button>
      </div>
      <div className="lh-rord-list" data-drag-scope data-testid="reorder-list">
        {folders.map((category, index) => (
          <Fragment key={category.id}>
            {drag.kind === 'folder' && drag.gap === index ? <div className="lh-ins folders" aria-hidden="true" /> : null}
            <div className="lh-rord-row" data-folder-block={category.id} data-ghost={drag.carried.includes(category.id) ? 'true' : undefined}>
              <span className="lh-grip" role="img" aria-label={`Drag ${category.title}`} onPointerDown={(event) => startDrag(event, { kind: 'folder', id: category.id }, { touch: true, liftSelector: '.lh-rord-row' })}>{GRIP}</span>
              <span className="lb">{category.title}</span>
              <button type="button" className="lh-rord-btn" aria-label={`Move ${category.title} up`} disabled={index === 0} onClick={() => void moveCategory(category.id, -1).catch(() => {})}>
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 14l5-5 5 5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
              <button type="button" className="lh-rord-btn" aria-label={`Move ${category.title} down`} disabled={index === folders.length - 1} onClick={() => void moveCategory(category.id, 1).catch(() => {})}>
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
            </div>
            {drag.kind === 'folder' && drag.gap === folders.length && index === folders.length - 1 ? <div className="lh-ins folders" aria-hidden="true" /> : null}
          </Fragment>
        ))}
      </div>
      <p className="lh-rord-note">Feeds inside a folder stay A to Z.</p>
    </PhoneSheet>
  );
}

export function ReadingPane({ actions }: { actions: PaneActions }) {
  const feeds = useArticleFeeds();
  const categories = useFeedsStore((s) => s.categories);
  const counters = useFeedsStore((s) => s.counters);
  const filter = useEntriesStore(useShallow((s) => ({ feedId: s.feedId, categoryId: s.categoryId, starred: s.starred, status: s.status, mediaType: s.mediaType, viewId: s.viewId })));
  const { effectiveOffline: offline } = useEffectiveOfflineState();
  const pinned = usePinnedFeeds();
  const keptCount = useReadLaterCount();
  const highlightCount = useHighlightCount();
  const isPhone = useIsMobile();

  const current = currentReadingRow(filter);
  const views = useViewsStore((s) => s.views);
  const viewCounts = useViewsStore((s) => s.counts);
  useEffect(() => {
    void useViewsStore.getState().fetchViews();
  }, []);
  // A view's unread count follows the feed counters (they change when stories arrive or are read).
  useEffect(() => {
    if (counters) void useViewsStore.getState().fetchCounts();
  }, [counters]);
  const unreads = counters?.unreads ?? {};
  const newChips = useNewCounts();

  // Folders keep the server's order (people reorder them); feeds inside a folder are A to Z.
  const folders = useMemo(
    () =>
      orderedFolderIds(categories)
        .map((id) => categories.find((c) => c.id === id))
        .filter((c): c is Category => !!c)
        .map((c) => ({
          category: c,
          feeds: feeds.filter((f) => f.category?.id === c.id).sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })),
        })),
    [categories, feeds],
  );

  const pinnedFeeds = useMemo(
    () => pinned.ids.map((id) => feeds.find((f) => f.id === id)).filter((f): f is Feed => !!f).slice(0, MAX_PINNED),
    [pinned.ids, feeds],
  );
  const pinnedSet = useMemo(() => new Set(pinnedFeeds.map((f) => f.id)), [pinnedFeeds]);

  // The first folder starts open, as drawn; the folder of the current feed opens with it.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || folders.length === 0) return;
    seeded.current = true;
    setExpanded(new Set([folders[0].category.id]));
  }, [folders]);
  useEffect(() => {
    if (current?.kind !== 'feed') return;
    const owner = feeds.find((f) => f.id === current.id)?.category?.id;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opens the folder of the current feed, and again when the feeds list refreshes
    if (owner != null) setExpanded((prev) => (prev.has(owner) ? prev : new Set(prev).add(owner)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on what the current view is, not on the view object
  }, [current?.kind, current?.kind === 'feed' ? current.id : null, feeds]);

  const startDrag = useDragOrganize({
    isOpen: (id) => expanded.has(id),
    open: (id) => setExpanded((prev) => (prev.has(id) ? prev : new Set(prev).add(id))),
  });
  const drag = useDragStore(useShallow((s) => ({ kind: s.active?.kind ?? null, carried: s.active?.ids ?? NONE, gap: s.gap, insert: s.insert })));
  const feedDrag = (feed: Feed) => (event: React.PointerEvent) => {
    const payload: DragPayload = { kind: 'feed', ids: [feed.id] };
    startDrag(event, payload);
  };

  const selectRow = (id: ReadingRowId) => actions.onSelectView(selectionForRow(id));

  const rows: ReadingRowId[] = ['all', 'readlater'];
  const allUnread = totalUnread(counters, feeds);

  // Offline, Read later stays (Today is a rail section of its own and keeps its edition.
  if (offline) {
    return (
      <PaneFrame title="Feeds" footer={<PaneFoot actions={actions} showFeeds={false} />}>
        <PaneRow label={ROW_LABEL.readlater} icon={ROW_ICON.readlater} count={keptCount} current={current?.kind === 'row' && current.id === 'readlater'} onClick={() => selectRow('readlater')} />
        <p className="lh-pane-note">You are offline. Books keep what you saved on this device.</p>
      </PaneFrame>
    );
  }

  return (
    <PaneFrame title="Feeds" action={{ label: 'Follow a site', onClick: () => actions.onAddFeed(undefined, 'rss') }} footer={<PaneFoot actions={actions} showFeeds />}>
      {rows.map((id) => (
        <PaneRow
          key={id}
          label={ROW_LABEL[id]}
          icon={ROW_ICON[id]}
          count={id === 'all' ? allUnread : id === 'readlater' ? keptCount : null}
          current={current?.kind === 'row' && current.id === id}
          onClick={() => selectRow(id)}
        />
      ))}

      <PaneRow
        label="Highlights"
        icon="highlight"
        count={highlightCount}
        current={false}
        onClick={() => {
          // The Commonplace is one view: it opens in the Books stage, on the stories' highlights from here.
          useCommonplaceStore.getState().setKind('articles');
          useBooksStore.getState().setBooksView('highlights');
          actions.onSelectView(SECTION_SELECTION.books);
        }}
      />

      {views.length > 0 ? (
        <PaneSection title="Views">
          {views.map((view) => (
            <PaneRow
              key={view.id}
              label={view.name}
              icon="search"
              count={viewCounts[view.id] ?? null}
              current={current?.kind === 'view' && current.id === view.id}
              onClick={() => actions.onSelectView({ ...READING_LIST, viewId: view.id, viewQuery: view.query })}
              onContextMenu={(event) => {
                event.preventDefault();
                useMenusStore.getState().openMenu({ kind: 'view', view, ...anchorFromEvent(event) });
              }}
            />
          ))}
        </PaneSection>
      ) : null}

      {pinnedFeeds.length > 0 ? (
        <PaneSection title="Pinned">
          {pinnedFeeds.map((feed) => (
            <FeedRow
              key={feed.id}
              feed={feed}
              unread={unreads[feed.id] ?? 0}
              current={current?.kind === 'feed' && current.id === feed.id}
              pinned
              onSelect={() => actions.onSelectView({ ...READING_LIST, feedId: feed.id })}
              onTogglePin={() => pinned.toggle(feed.id)}
              onDragStart={feedDrag(feed)}
            />
          ))}
        </PaneSection>
      ) : null}

      {isPhone ? <FolderReorderSheet /> : null}
      {folders.length > 0 ? (
        <PaneSection title="Folders" note={`${feeds.length} ${feeds.length === 1 ? 'feed' : 'feeds'}`}>
          {folders.map(({ category, feeds: categoryFeeds }, index) => {
            const open = expanded.has(category.id);
            const insertAt = drag.kind === 'feed' && drag.insert?.folderId === category.id ? drag.insert.index : null;
            let landed = 0;
            return (
              <Fragment key={category.id}>
              {drag.kind === 'folder' && drag.gap === index ? <div className="lh-ins folders" aria-hidden="true" /> : null}
              <div data-folder-block={category.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <FolderRow
                  category={category}
                  feeds={categoryFeeds}
                  unread={categoryFeeds.reduce((sum, f) => sum + (unreads[f.id] ?? 0), 0)}
                  chip={newChips[category.id]}
                  current={current?.kind === 'category' && current.id === category.id}
                  expanded={open}
                  onToggle={() =>
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (!next.delete(category.id)) next.add(category.id);
                      return next;
                    })
                  }
                  onSelect={() => actions.onSelectView({ ...READING_LIST, categoryId: category.id })}
                  onDragStart={(event) => startDrag(event, { kind: 'folder', id: category.id })}
                />
                {open
                  ? categoryFeeds.map((feed) => {
                      const isCarried = drag.carried.includes(feed.id);
                      const line = insertAt !== null && !isCarried && landed++ === insertAt;
                      return (
                      <Fragment key={feed.id}>
                      {line ? <div className="lh-ins" aria-hidden="true" /> : null}
                      <FeedRow
                        feed={feed}
                        sub
                        unread={unreads[feed.id] ?? 0}
                        // A pinned feed shows as current in Pinned only, so one row is coral.
                        current={current?.kind === 'feed' && current.id === feed.id && !pinnedSet.has(feed.id)}
                        pinned={pinnedSet.has(feed.id)}
                        onSelect={() => actions.onSelectView({ ...READING_LIST, feedId: feed.id })}
                        onTogglePin={() => pinned.toggle(feed.id)}
                        onDragStart={feedDrag(feed)}
                      />
                      </Fragment>
                      );
                    })
                  : null}
                {open && insertAt !== null && insertAt >= categoryFeeds.filter((f) => !drag.carried.includes(f.id)).length ? <div className="lh-ins" aria-hidden="true" /> : null}
              </div>
              {drag.kind === 'folder' && drag.gap === folders.length && index === folders.length - 1 ? <div className="lh-ins folders" aria-hidden="true" /> : null}
              </Fragment>
            );
          })}
        </PaneSection>
      ) : null}
    </PaneFrame>
  );
}

export function BooksPane({ actions }: { actions: PaneActions }) {
  return (
    <PaneFrame title="Books" footer={<PaneFoot actions={actions} showFeeds={false} />}>
      <BooksPaneRows />
    </PaneFrame>
  );
}
