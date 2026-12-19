/**
 * @file DockedBar.tsx
 * @description The desktop top bar, docked to the top of the stage's card: the view's icon, its name and a quiet count; then, over a list, ONE View menu (Layout and Open stories; lists always show every story and All feeds, folders and feeds are always a front page), and Mark all read (its label gives way below 640 px). Translucent (`--bar` with a backdrop blur), so what scrolls under it shows through. While a story is open it becomes ONE bar across the stage: over the list the view name and its count; over the story the StoryBar in its docked skin (components/reader/StoryBar). The story's state and actions come from stores/readerBar.
 * Used by: DesktopShell.
 */
import { useRef, useState, type ReactNode } from 'react';
import { DockedBar as FrameerDockedBar } from '@frameer/shell';
import { LineIcon, type LineName } from '@/icons/LineIcon';
import { hueVar } from '@frameer/lib/hues';
import { FeedIcon } from '@/components/feeds/FeedIcon';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { StoryBar } from '@/components/reader/StoryBar';
import { useFolderHue } from '@/stores/hues';
import { useEntriesStore } from '@/stores/entries';
import { useReaderBarStore } from '@/stores/readerBar';
import { useSettingsStore, type ListLayout, type OpenStories } from '@/stores/settings';
import { useToastsStore } from '@/stores/toasts';
import { resolveView } from '@/lib/view-scope';
import { useShellStore, useSidePanelOpen } from '@/stores/shell';
import { type BarInfo, type ViewFilter } from './paneModel';
import { FeedsBarCount, FeedsBarSegment } from '@/components/feeds/FeedsBar';
import { EinkPageCount } from './EinkPageCount';
import { BooksBarCount } from '@/components/books/BooksBar';
import { canToggleUnread, markAround, toggleUnreadOnly } from '@/lib/triage';
import { StageBarTitle } from './StageBar';
import { TickingCount } from './TickingCount';
import { BarSync } from './SyncStatus';
import './delight.css';
import './reader-bar.css';

const LAYOUTS: { mode: ListLayout; label: string; hint: string; icon: LineName }[] = [
  { mode: 'cards', label: 'Cards', hint: 'Pictures first, two or three across', icon: 'allboards' },
  { mode: 'list', label: 'List', hint: 'One line each, quick to scan', icon: 'list' },
];

const OPENS: { mode: OpenStories; label: string; short: string; hint: string }[] = [
  { mode: 'beside', label: 'Beside the list', short: 'Beside', hint: 'A scrolling reader next to the list' },
  { mode: 'full', label: 'Full screen', short: 'Full screen', hint: 'Pages, in one or two columns' },
];

function FolderGlyph({ id }: { id: string }) {
  const hue = useFolderHue(id);
  return <LineIcon name="folder" size={20} style={{ color: hueVar(hue, 'stroke') }} />;
}

function BarIcon({ icon }: { icon: BarInfo['icon'] }) {
  if (icon.kind === 'line') return <LineIcon name={icon.name} size={20} />;
  if (icon.kind === 'folder') return <FolderGlyph id={icon.id} />;
  return (
    <span className="lh-fav">
      <FeedIcon feedId={icon.feed.id} iconId={icon.feed.icon?.icon_id} size={18} />
    </span>
  );
}

interface DockedBarProps {
  info: BarInfo;
  count: string;
  filter: ViewFilter;
  /** A story is open beside the list: the bar spans the stage and carries the story's tools. */
  storyOpen: boolean;
  /** Reading shows the segments and Mark all read; Books does not. */
  reading: boolean;
  viewScopeKey: string;
  /** Extra tools for the current section (Books' upload). */
  actions?: ReactNode;
}

/** The one View menu of the list bar: how to lay the list out and open its stories. Lists always show every story (read ones step back) and All feeds, folders and feeds are always a front page, so neither is a choice. */
function ViewMenuButton({ viewScopeKey, mediaType }: { viewScopeKey: string; mediaType: string }) {
  const status = useEntriesStore((s) => s.status);
  const hasOpen = useEntriesStore((s) => s.selectedEntry !== null);
  const viewsByScope = useSettingsStore((s) => s.viewsByScope);
  const defaultViewMode = useSettingsStore((s) => s.defaultViewMode);
  const defaultOpenMode = useSettingsStore((s) => s.defaultOpenMode);
  const einkMode = useSettingsStore((s) => s.einkMode);
  const setViewModeForScope = useSettingsStore((s) => s.setViewModeForScope);
  const setOpenModeForScope = useSettingsStore((s) => s.setOpenModeForScope);
  const makeViewDefault = useSettingsStore((s) => s.makeViewDefault);
  const applyViewToAll = useSettingsStore((s) => s.applyViewToAll);
  const { layout, open } = resolveView(viewScopeKey, viewsByScope, { defaultViewMode, defaultOpenMode });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ x: number; y: number; opener: HTMLButtonElement | null } | null>(null);
  const current = LAYOUTS.find((l) => l.mode === layout) ?? LAYOUTS[1];
  const currentOpen = OPENS.find((o) => o.mode === open) ?? OPENS[0];
  // E-ink always opens stories full screen, in pages, so the choice is not offered there.
  const buttonLabel = einkMode ? current.label : `${current.label} · ${currentOpen.short}`;

  const nodes: MenuNode[] = [
    { type: 'label', label: 'Layout' },
    ...LAYOUTS.map(({ mode, label, hint, icon }) => ({ type: 'item' as const, id: `layout-${mode}`, label, hint, icon: <LineIcon name={icon} size={16} />, checked: layout === mode, onSelect: () => setViewModeForScope(viewScopeKey, mode) })),
    ...(einkMode
      ? []
      : ([
          { type: 'sep' },
          { type: 'label', label: 'Open stories' },
          ...OPENS.map(({ mode, label, hint }) => ({ type: 'item' as const, id: `open-${mode}`, label, hint, checked: open === mode, onSelect: () => setOpenModeForScope(viewScopeKey, mode) })),
        ] satisfies MenuNode[])),
    ...(canToggleUnread(mediaType)
      ? ([
          { type: 'sep' },
          { type: 'label', label: 'Show' },
          { type: 'item', id: 'show-all', label: 'Every story', checked: status !== 'unread', onSelect: () => useEntriesStore.getState().setFilter({ status: 'all' }) },
          { type: 'item', id: 'show-unread', label: 'Unread only', shortcut: 'U', checked: status === 'unread', onSelect: () => useEntriesStore.getState().setFilter({ status: 'unread' }) },
        ] satisfies MenuNode[])
      : []),
    ...(mediaType !== 'today'
      ? ([
          { type: 'sep' },
          { type: 'label', label: 'Open story' },
          { type: 'item', id: 'mark-above', label: 'Mark above read', shortcut: '⇧K', disabled: !hasOpen, onSelect: () => markAround('above') },
          { type: 'item', id: 'mark-below', label: 'Mark below read', shortcut: '⇧J', disabled: !hasOpen, onSelect: () => markAround('below') },
        ] satisfies MenuNode[])
      : []),
    { type: 'sep' },
    {
      type: 'item',
      id: 'view-make-default',
      label: 'Make this the default for new views',
      muted: true,
      onSelect: () => {
        // Store this view's choice first, so the defaults copy what is on screen.
        setViewModeForScope(viewScopeKey, layout);
        setOpenModeForScope(viewScopeKey, open);
        makeViewDefault(viewScopeKey);
        useToastsStore.getState().push({ message: `New views open as ${buttonLabel}`, durationMs: 3000 });
      },
    },
    {
      type: 'item',
      id: 'view-use-for-all',
      label: 'Use for all views',
      muted: true,
      onSelect: () => {
        setViewModeForScope(viewScopeKey, layout);
        setOpenModeForScope(viewScopeKey, open);
        applyViewToAll(viewScopeKey);
        useToastsStore.getState().push({ message: `Every view now opens as ${buttonLabel}`, durationMs: 3000 });
      },
    },
  ];

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="lh-tool lh-view-btn"
        aria-label={`View: ${buttonLabel}`}
        title="View"
        aria-haspopup="menu"
        aria-expanded={at !== null}
        data-testid="view-menu"
        onClick={() => {
          if (at) {
            setAt(null);
            return;
          }
          const rect = buttonRef.current?.getBoundingClientRect();
          if (rect) setAt({ x: rect.right - 200, y: rect.bottom + 6, opener: buttonRef.current });
        }}
      >
        <LineIcon name={current.icon} size={18} />
        <span className="lh-tool-label">{buttonLabel}</span>
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {at ? (
        <Menu
          nodes={nodes}
          ariaLabel="View"
          x={at.x}
          y={at.y}
          restoreFocus={at.opener}
          toggleAnchor={at.opener}
          onClose={() => setAt(null)}
        />
      ) : null}
    </>
  );
}

export function DockedBar({ info, count, filter, storyOpen, reading, viewScopeKey, actions }: DockedBarProps) {
  const markAllAsRead = useEntriesStore((s) => s.markAllAsRead);
  const session = useReaderBarStore((s) => s.session);
  // A side panel has its own header row, so the bar stops at its edge.
  const panelShown = useShellStore((s) => s.sidePanel !== null);
  const settingsOpen = useSidePanelOpen('reading');

  const title = (
    <StageBarTitle
      icon={<BarIcon icon={info.icon} />}
      title={info.title}
      metaTitle={count}
      meta={filter.mediaType === 'feeds' ? <FeedsBarCount /> : filter.mediaType === 'books' ? <BooksBarCount /> : <TickingCount text={count} view={info.title} />}
    />
  );

  if (storyOpen) {
    return (
      <div data-docked-bar data-testid="docked-bar" data-story="true" data-panel={panelShown} className="lh-dock lh-dock-story">
        <div className="lh-bl">
          {title}
          <BarSync />
          <span style={{ flex: 1 }} />
          <EinkPageCount />
        </div>
        <div className="lh-br">
          <StoryBar skin="docked" session={session} settingsOpen={settingsOpen} />
        </div>
      </div>
    );
  }

  const tools = (
    <div className="flex items-center gap-2">
      {reading ? (
        <>
          {filter.mediaType === 'today' ? null : <ViewMenuButton viewScopeKey={viewScopeKey} mediaType={filter.mediaType} />}
          {canToggleUnread(filter.mediaType) ? (
            <button type="button" className="lh-tool" aria-label="Unread only" aria-pressed={filter.status === 'unread'} title="Unread only (U)" data-testid="unread-toggle" onClick={toggleUnreadOnly}>
              <LineIcon name="unread" size={18} />
              <span className="lh-tool-label">Unread</span>
            </button>
          ) : null}
          {filter.mediaType === 'readlater' ? null : (
            <button type="button" className="lh-tool" aria-label="Mark all read" title="Mark all read" onClick={() => void markAllAsRead()}>
              <LineIcon name="markallread" size={18} />
              <span className="lh-tool-label">Mark all read</span>
            </button>
          )}
          <EinkPageCount />
        </>
      ) : null}
      {filter.mediaType === 'feeds' ? <FeedsBarSegment /> : null}
      {actions}
    </div>
  );
  return (
    <FrameerDockedBar
      testId="docked-bar"
      data-story="false"
      data-panel={panelShown}
      crumbs={<span className="flex min-w-0 flex-1 items-center gap-2 pl-2.5">{title}</span>}
      status={<BarSync />}
      trailing={tools}
    />
  );
}
