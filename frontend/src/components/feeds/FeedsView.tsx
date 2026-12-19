/**
 * @file FeedsView.tsx
 * @description Managing feeds as a view, not a modal: a table in the stage with a favicon ringed in the feed's hue, its folder, unread, the last story and a health chip (Fine, Slow, Quiet, Failing, Paused). All groups the feeds under their folder headers (server order, feeds A to Z), and a header is where a dragged feed or ticked stack lands; Problems, Paused and a typed filter show a flat list, problems first. A row opens Edit feed in the side panel; ticking rows raises the selection pill (Move to folder, Refresh, Pause, Unfollow). The Folders tab lists the folders with their hue, a rename, and delete once empty. On the Feeds tab's All list, a wide stage opens with the pigeonholes (PigeonholeBand).
 * Used by: routes/_app.tsx (the stage when mediaType is 'feeds').
 */
/* eslint-disable react-refresh/only-export-components -- the view exports the rules its tests and bar share; hot reload falls back to a full reload */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, ModalFooter } from '@frameer/components';
import { LineIcon } from '@/icons/LineIcon';
import { hueVar } from '@frameer/lib/hues';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { FeedIcon } from '@/components/feeds/FeedIcon';
import { classifyFeedHealth, formatAgo, isProblem, sortProblemsFirst } from '@/lib/feed-health';
import { orderedFolderIds, useArticleFeeds, useFeedsStore } from '@/stores/feeds';
import { useDragOrganize, useDragStore, useIsCarried } from '@/components/shell/useDragOrganize';
import { useFeedHue, useFolderHue, useHuesStore } from '@/stores/hues';
import { useFeedsViewStore } from '@/stores/feedsView';
import { useMenusStore } from '@/stores/menus';
import { useSelectionStore } from '@/stores/selection';
import { closeSidePanelIf, useSidePanelOpen } from '@/stores/shell';
import { toastUndo, useToastsStore } from '@/stores/toasts';
import type { Category, Feed } from '@/types/api';
import { FolderSwatch } from './FolderChips';
import { HealthChip } from './HealthChip';
import { PigeonholeBand } from './PigeonholeBand';
import { FEED_PANEL_ID, openFeedPanel } from './FeedPanel';
import './feeds.css';
import '@/components/shell/drag.css';
import '@/components/ui/menus.css';

function say(message: string) {
  useToastsStore.getState().push({ message, durationMs: 3000 });
}

/** The feeds the view manages: every feed, in every folder. */
export function useManagedFeeds(): Feed[] {
  return useArticleFeeds();
}

function FolderTag({ category }: { category: Category | undefined }) {
  if (!category) return <span className="m2">None</span>;
  return (
    <span className="lh-fchip">
      <FolderSwatch id={category.id} />
      <span>{category.title}</span>
    </span>
  );
}

function FeedFav({ feed }: { feed: Feed }) {
  const hue = useFeedHue(feed.id);
  return (
    <span className="lh-fav" style={{ width: 22, height: 22, borderRadius: 7, background: hueVar(hue, 'fill'), boxShadow: `0 0 0 1.5px ${hueVar(hue, 'stroke')}` }}>
      <FeedIcon feedId={feed.id} iconId={feed.icon?.icon_id} size={20} />
    </span>
  );
}

function Tick() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

interface RowProps {
  feed: Feed;
  unread: number;
  selected: boolean;
  current: boolean;
  now: number;
  onOpen: (event: React.MouseEvent | React.KeyboardEvent) => void;
  onToggle: (event: React.MouseEvent | React.KeyboardEvent) => void;
  /** Undefined for a feed that cannot be dragged. */
  onDragStart?: (event: React.PointerEvent) => void;
}

function FeedRow({ feed, unread, selected, current, now, onOpen, onToggle, onDragStart }: RowProps) {
  const health = classifyFeedHealth(feed, now);
  const carried = useIsCarried('feed', feed.id);
  return (
    <div
      role="row"
      data-ghost={carried ? 'true' : undefined}
      data-can-drag={onDragStart ? 'true' : undefined}
      onPointerDown={onDragStart}
      tabIndex={0}
      className={`lh-tr row${selected ? ' sel' : ''}${current && !selected ? ' cur' : ''}`}
      aria-selected={selected}
      aria-label={`${feed.title}, ${health.label}`}
      data-testid="feed-row"
      data-feed-id={feed.id}
      data-health={health.state}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          onOpen(event);
        } else if (event.key === ' ') {
          event.preventDefault();
          onToggle(event);
        }
      }}
    >
      <span role="cell">
        {onDragStart ? (
          <span className="lh-grip" aria-hidden="true">
            <svg width="8" height="14" viewBox="0 0 8 14"><g fill="currentColor"><circle cx="2" cy="2" r="1.3" /><circle cx="6" cy="2" r="1.3" /><circle cx="2" cy="7" r="1.3" /><circle cx="6" cy="7" r="1.3" /><circle cx="2" cy="12" r="1.3" /><circle cx="6" cy="12" r="1.3" /></g></svg>
          </span>
        ) : null}
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={`Select ${feed.title}`}
          className="lh-rck"
          tabIndex={-1}
          onClick={(event) => {
            event.stopPropagation();
            onToggle(event);
          }}
        >
          {selected ? <Tick /> : null}
        </button>
      </span>
      <span role="cell" className="lh-tr-feed">
        <FeedFav feed={feed} />
        <span>{feed.title}</span>
      </span>
      <span role="cell">
        <FolderTag category={feed.category} />
      </span>
      <span role="cell" className="m2">{unread}</span>
      <span role="cell" className="m2">{formatAgo(feed.last_entry_at, now)}</span>
      <span role="cell">
        <HealthChip state={health.state} label={health.label} />
      </span>
    </div>
  );
}

function BulkUnfollowDialog({ feeds, onClose }: { feeds: Feed[]; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const open = feeds.length > 0;
  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title={`Unfollow ${feeds.length} ${feeds.length === 1 ? 'feed' : 'feeds'}?`}
      size="sm"
      footer={
        <ModalFooter
          onCancel={onClose}
          isSubmitting={busy}
          submitLabel="Unfollow"
          submitVariant="danger"
          onSubmit={async () => {
            setBusy(true);
            try {
              const { deleteFeed } = useFeedsStore.getState();
              for (const feed of feeds) await deleteFeed(feed.id);
              useSelectionStore.getState().clear();
              say(`Unfollowed ${feeds.length} ${feeds.length === 1 ? 'feed' : 'feeds'}`);
              onClose();
            } catch {
              // the store keeps the error; the dialog stays so it can be tried again
            } finally {
              setBusy(false);
            }
          }}
        />
      }
    >
      <div data-testid="bulk-unfollow-dialog" className="text-sm text-[var(--color-text-secondary)]">
        <p className="mb-2">You will stop receiving their stories. Stories in Read later stay there.</p>
        <p>{feeds.map((f) => f.title).join(', ')}</p>
      </div>
    </Modal>
  );
}

function SelectionPill({ feeds, folders }: { feeds: Feed[]; folders: Category[] }) {
  const clear = useSelectionStore((s) => s.clear);
  const [menu, setMenu] = useState<{ x: number; y: number; opener: HTMLElement } | null>(null);
  const [unfollow, setUnfollow] = useState<Feed[]>([]);
  const count = feeds.length;
  const noun = count === 1 ? 'feed' : 'feeds';
  const allPaused = count > 0 && feeds.every((f) => f.disabled);

  const moveNodes: MenuNode[] = folders.map((folder) => ({
    type: 'item',
    id: `move-${folder.id}`,
    label: folder.title,
    icon: <FolderGlyph id={folder.id} />,
    onSelect: () => void useFeedsStore.getState().moveFeeds(feeds.map((f) => f.id), folder.id).catch(() => say('Could not move the feeds')),
  }));

  const refresh = () => {
    void Promise.all(feeds.map((f) => useFeedsStore.getState().refreshFeed(f.id))).then(() => useFeedsStore.getState().fetchFeeds());
    say(`Checking ${count} ${noun}`);
  };

  const pause = () => {
    const next = !allPaused;
    const previous = feeds.map((f) => ({ id: f.id, disabled: f.disabled }));
    const { updateFeed } = useFeedsStore.getState();
    void Promise.all(feeds.map((f) => updateFeed(f.id, { disabled: next }))).then(() =>
      toastUndo(`${next ? 'Paused' : 'Resumed'} ${count} ${noun}`, () => {
        void Promise.all(previous.map((p) => updateFeed(p.id, { disabled: p.disabled })));
      }),
    );
  };

  return (
    <>
      <div className="lh-bar" role="toolbar" aria-label={`${count} ${noun} selected`} data-testid="selection-pill">
        <button type="button" className="lh-bb" aria-label="Clear selection" style={{ padding: '0 8px 0 4px' }} onClick={clear}>
          <span className="lh-bb-count" data-testid="selection-count">{count}</span>
          <span>selected</span>
        </button>
        <span className="lh-vsep" />
        <button
          type="button"
          className="lh-bb"
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setMenu({ x: rect.left, y: rect.top - (folders.length * 32 + 24), opener: event.currentTarget });
          }}
        >
          Move to folder
        </button>
        <button type="button" className="lh-bb" onClick={refresh}>
          Refresh
        </button>
        <button type="button" className="lh-bb" onClick={pause}>
          {allPaused ? 'Resume' : 'Pause'}
        </button>
        <span className="lh-vsep" />
        <button type="button" className="lh-bb" style={{ color: 'var(--coral-ink)' }} onClick={() => setUnfollow(feeds)}>
          Unfollow
        </button>
      </div>
      {menu ? <Menu nodes={moveNodes} ariaLabel="Move to folder" x={menu.x} y={menu.y} restoreFocus={menu.opener} onClose={() => setMenu(null)} /> : null}
      <BulkUnfollowDialog feeds={unfollow} onClose={() => setUnfollow([])} />
    </>
  );
}

function FolderGlyph({ id }: { id: string }) {
  const hue = useFolderHue(id);
  return <LineIcon name="folder" size={18} style={{ color: hueVar(hue, 'stroke') }} />;
}

function FeedsTable({ onFollow }: { onFollow: () => void }) {
  const managed = useManagedFeeds();
  const categories = useFeedsStore((s) => s.categories);
  const counters = useFeedsStore((s) => s.counters);
  const filter = useFeedsViewStore((s) => s.filter);
  const query = useFeedsViewStore((s) => s.query);
  const panelFeedId = useFeedsViewStore((s) => s.panelFeedId);
  const panelOpen = useSidePanelOpen(FEED_PANEL_ID);
  const selectedIds = useSelectionStore((s) => s.selectedIds);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  // Health and the "ago" column read the clock; it ticks each minute rather than on every render.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const needle = query.trim().toLowerCase();
  // Folder headers only when the whole list shows; a typed filter, Problems or Paused is one flat list.
  const grouped = filter === 'all' && !needle;

  const rows = useMemo(() => {
    const sorted = sortProblemsFirst(managed, now);
    if (filter === 'problems') return sorted.filter((f) => isProblem(classifyFeedHealth(f, now)));
    if (filter === 'paused') return sorted.filter((f) => f.disabled);
    return sorted;
  }, [managed, filter, now]);
  const matching = useMemo(
    () => (needle ? rows.filter((f) => [f.title, f.feed_url, f.site_url, f.category?.title].some((text) => text?.toLowerCase().includes(needle))) : rows),
    [rows, needle],
  );

  // Server folder order; feeds A to Z inside.
  const groups = useMemo(() => {
    if (!grouped) return [];
    return orderedFolderIds(categories)
      .map((id) => categories.find((c) => c.id === id))
      .filter((c): c is Category => !!c)
      .map((category) => ({
        category,
        feeds: matching.filter((f) => f.category?.id === category.id).sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })),
      }));
  }, [grouped, categories, matching]);

  const visible = useMemo(
    () => (grouped ? groups.filter((g) => !collapsed.has(g.category.id)).flatMap((g) => g.feeds) : matching),
    [grouped, groups, collapsed, matching],
  );
  const orderedIds = useMemo(() => visible.map((f) => f.id), [visible]);
  const picked = matching.filter((f) => selectedIds.has(f.id));
  // Move to folder offers the folders the panes show: server order.
  const folders = useMemo(
    () =>
      orderedFolderIds(categories)
        .map((id) => categories.find((c) => c.id === id))
        .filter((c): c is Category => !!c),
    [categories],
  );

  const startDrag = useDragOrganize({
    isOpen: (id) => !collapsed.has(id),
    open: (id) =>
      setCollapsed((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      }),
  });
  const dropFolder = useDragStore((s) => (s.active?.kind === 'feed' ? s.overFolder : null));
  const opening = useDragStore((s) => s.opening);
  const dragStart = (feed: Feed) => (event: React.PointerEvent) => {
    const ids = selectedIds.has(feed.id) && selectedIds.size > 1 ? Array.from(selectedIds) : [feed.id];
    startDrag(event, { kind: 'feed', ids }, ids.length > 1 ? { stackLabel: { first: feed.title, more: ids.length - 1 } } : {});
  };

  const toggle = useCallback(
    (feed: Feed, event: React.MouseEvent | React.KeyboardEvent) => {
      const picks = useSelectionStore.getState();
      if (event.shiftKey) picks.selectRange(feed.id, orderedIds);
      else picks.toggle(feed.id);
    },
    [orderedIds],
  );

  if (matching.length === 0) {
    return (
      <div className="lh-fv-empty" data-testid="feeds-empty">
        {managed.length === 0 ? (
          <>
            <b>You are not following anything yet</b>
            <span>Follow a site, a subreddit or import a list.</span>
            <button type="button" className="lh-btn primary" onClick={onFollow}>Follow something</button>
          </>
        ) : needle ? (
          <>
            <b>No feed matches</b>
            <span>Nothing you follow has &ldquo;{query.trim()}&rdquo; in its title, address or folder.</span>
          </>
        ) : filter === 'problems' ? (
          <>
            <b>No problems</b>
            <span>Every feed is posting and answering.</span>
          </>
        ) : (
          <>
            <b>Nothing is paused</b>
            <span>Turn on Pause updates in a feed to stop checking it for a while.</span>
          </>
        )}
      </div>
    );
  }

  const renderRow = (feed: Feed) => (
    <FeedRow
      key={feed.id}
      feed={feed}
      unread={counters?.unreads[feed.id] ?? 0}
      selected={selectedIds.has(feed.id)}
      current={panelOpen && panelFeedId === feed.id}
      now={now}
      onDragStart={dragStart(feed)}
      onToggle={(event) => toggle(feed, event)}
      onOpen={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) toggle(feed, event);
        else openFeedPanel(feed);
      }}
    />
  );

  return (
    <>
      <div className="lh-fv-scroll" data-testid="feeds-table">
        <PigeonholeBand show={grouped} />
        <div role="table" aria-label="Followed feeds">
          <div className="lh-tr h" role="row">
            <span role="columnheader" />
            <span role="columnheader">Feed</span>
            <span role="columnheader">Folder</span>
            <span role="columnheader">Unread</span>
            <span role="columnheader">Last story</span>
            <span role="columnheader">Health</span>
          </div>
          {grouped
            ? groups.map(({ category, feeds: groupFeeds }) => {
                const isOpen = !collapsed.has(category.id);
                return (
                  <div key={category.id} role="rowgroup" data-folder-block={category.id}>
                    <FolderHeader
                      category={category}
                      count={groupFeeds.length}
                      open={isOpen}
                      dropping={dropFolder === category.id}
                      opening={opening === category.id}
                      onToggle={() =>
                        setCollapsed((prev) => {
                          const next = new Set(prev);
                          if (!next.delete(category.id)) next.add(category.id);
                          return next;
                        })
                      }
                    />
                    {isOpen ? groupFeeds.map(renderRow) : null}
                  </div>
                );
              })
            : matching.map(renderRow)}
        </div>
      </div>
      {picked.length > 0 ? <SelectionPill feeds={picked} folders={folders} /> : null}
    </>
  );
}

/** A folder's header in the grouped list: collapsible, a drop target, and ⌥↑/⌥↓ move the folder. */
function FolderHeader({ category, count, open, dropping, opening, onToggle }: {
  category: Category;
  count: number;
  open: boolean;
  dropping: boolean;
  opening: boolean;
  onToggle: () => void;
}) {
  const moveCategory = useFeedsStore((s) => s.moveCategory);
  return (
    <div
      className="lh-gh"
      role="row"
      tabIndex={0}
      aria-expanded={open}
      aria-label={`${category.title}, ${count} ${count === 1 ? 'feed' : 'feeds'}`}
      data-testid="folder-header"
      data-folder-id={category.id}
      data-drop={dropping ? 'true' : undefined}
      onClick={onToggle}
      onKeyDown={(event) => {
        if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
          event.preventDefault();
          void moveCategory(category.id, event.key === 'ArrowUp' ? -1 : 1)
            .catch(() => {})
            .then(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="folder-header"][data-folder-id="${category.id}"]`)?.focus()));
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onToggle();
        }
      }}
    >
      <svg className="chev" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <FolderGlyph id={category.id} />
      <span>{category.title}</span>
      <span className="m">{count} {count === 1 ? 'feed' : 'feeds'}</span>
      {dropping ? <span className="lh-gh-hint">{opening ? 'opens in 0.6 s' : 'drop to move here'}</span> : null}
    </div>
  );
}

function FolderRow({ category, feedCount }: { category: Category; feedCount: number }) {
  const hue = useFolderHue(category.id);
  const setFolderHue = useHuesStore((s) => s.setFolderHue);
  const [name, setName] = useState(category.title);
  // A rename from elsewhere replaces the draft: adjust state during render rather than in an effect.
  const [seenTitle, setSeenTitle] = useState(category.title);
  if (seenTitle !== category.title) {
    setSeenTitle(category.title);
    setName(category.title);
  }
  const [menu, setMenu] = useState<{ x: number; y: number; opener: HTMLElement } | null>(null);

  const rename = async () => {
    const next = name.trim();
    if (!next) {
      setName(category.title);
      return;
    }
    if (next === category.title) return;
    try {
      await useFeedsStore.getState().updateCategory(category.id, { title: next });
    } catch {
      setName(category.title);
      say('Could not rename the folder');
    }
  };

  const nodes: MenuNode[] = [{ type: 'hues', label: 'Folder color', value: hue, onPick: (picked) => setFolderHue(category.id, picked) }];

  return (
    <>
      <div className="lh-fl-row" data-testid="folder-row">
        <button
          type="button"
          className="lh-tb"
          aria-label={`Color of ${category.title}`}
          aria-haspopup="menu"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setMenu({ x: rect.left, y: rect.bottom + 4, opener: event.currentTarget });
          }}
          style={{ width: 22, height: 22 }}
        >
          <LineIcon name="folder" size={20} style={{ color: hueVar(hue, 'stroke') }} />
        </button>
        <input
          aria-label={`Name of ${category.title}`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => void rename()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') (event.currentTarget as HTMLInputElement).blur();
            else if (event.key === 'Escape') {
              setName(category.title);
              (event.currentTarget as HTMLInputElement).blur();
            }
          }}
        />
        <span className="lh-fl-count">{feedCount} {feedCount === 1 ? 'feed' : 'feeds'}</span>
        <button type="button" className="lh-linkbtn danger" onClick={() => useMenusStore.getState().requestDeleteFolder(category)}>
          Delete
        </button>
      </div>
      {menu ? <Menu nodes={nodes} ariaLabel={`Color of ${category.title}`} x={menu.x} y={menu.y} restoreFocus={menu.opener} onClose={() => setMenu(null)} /> : null}
    </>
  );
}

function FoldersTab() {
  const categories = useFeedsStore((s) => s.categories);
  const feeds = useArticleFeeds();
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const folders = useMemo(
    () => orderedFolderIds(categories).map((id) => categories.find((c) => c.id === id)).filter((c): c is Category => !!c),
    [categories],
  );

  const add = async () => {
    const next = title.trim();
    if (!next) return;
    try {
      await useFeedsStore.getState().createCategory(next);
      setTitle('');
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the folder');
    }
  };

  return (
    <div className="lh-fv-scroll" data-testid="folders-tab">
      <div className="lh-fl">
        <div className="lh-fl-new">
          <label className="lh-field">
            <input
              placeholder="New folder"
              aria-label="New folder name"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void add();
              }}
            />
          </label>
          <button type="button" className="lh-btn" disabled={!title.trim()} onClick={() => void add()}>
            Add folder
          </button>
        </div>
        {error ? <p className="lh-sub-err" role="alert">{error}</p> : null}
        <div role="list" aria-label="Folders">
          {folders.map((category) => (
            <FolderRow key={category.id} category={category} feedCount={feeds.filter((f) => f.category?.id === category.id).length} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function FeedsView({ onFollow }: { onFollow: () => void }) {
  const tab = useFeedsViewStore((s) => s.tab);

  // The panel belongs to this view when it opened here.
  useEffect(() => () => closeSidePanelIf(FEED_PANEL_ID), []);

  return (
    <div className="lh-fv" data-testid="feeds-view">
      {tab === 'feeds' ? <FeedsTable onFollow={onFollow} /> : <FoldersTab />}
    </div>
  );
}
