/**
 * @file DesktopShell.tsx
 * @description The desktop shell: the rail on the canvas, flush left, and one card beside it that holds the docked pane (its left part) and the stage (list or list | story, the side panel slot, and the docked bar over the stage only). The frame is a three-column grid, `62px <pane> 1fr`; the side (`aside`) is a subgrid over the first two columns, so the rail runs the full height while the pane, like the stage, stops above the band row. It is the suite's frame (Frameer's `AppFrame`) drawn as Lighthouse's own grid, since AppFrame's flex row has no band row, full view or easing columns; like AppFrame it sets `--rail-surface` to the canvas (shell.css) so the rail's icons occlude with what they stand on. While a story is open the pane tucks into the rail (the pane column goes to 0) and the stage becomes a 340 px list beside the story; hovering the rail or ⌘\ floats the pane back over the list.
 * A story that opens in the full view (Full screen, e-ink, lifted with F, or any story from Today: lib/reader-mode) renders in the `lh-full` slot, which fills the stage card (the rail stays, the pane tucked into it), in every layout; the list stays mounted under it. Today has no pane at all: the frame keeps the rail-only columns.
 * While the pane docks or tucks, the frame eases its columns and the stage's content keeps its end width until the ease is over (frameMotion).
 * Today (mediaType 'today'), Listen and Watch are the whole stage: they draw their own bar, so there is no DockedBar and no status line. The rail runs the full height; the band row sits under the card (pane and stage) and has no height while idle.
 * Each pane opens with its heading row (PaneFrame: the section's name and the pane's actions), drawn like the docked bar and level with it, so one bar line runs across the card. While the pane docks the stage's bar therefore starts one level below the section (paneModel's `barInfo`, Settings' breadcrumb); floating or collapsed, it names the section again.
 * Settings (the `/settings` routes) is a section like the others: the pane lists its sections (SettingsPane) and the stage shows the current one with its own bar (SettingsStage), in place of the view, its story and the side panel, which wait unmounted until a view is picked again. `/settings` alone goes on to the first section, since the pane already is the list.
 * Used by: AppLayout (desktop branch).
 */
import { isTypingTarget } from '@/lib/event-target';
import { startTransition, useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate } from '@tanstack/react-router';
import { FloatingPane } from '@frameer/shell';
import { useShallow } from 'zustand/react/shallow';
import { SettingsPane } from '@/components/settings/SettingsNav';
import { SettingsStage } from '@/components/settings/SettingsPage';
import { FIRST_SETTINGS_SECTION } from '@/components/settings/settingsModel';
import { useSettingsRoute } from '@/components/settings/useSettingsRoute';
import { ViewTransition } from '@/components/layout/ViewTransition';
import { useViewsStore } from '@/stores/views';
import { useEntriesStore } from '@/stores/entries';
import { useFeedsStore } from '@/stores/feeds';
import { useSettingsStore } from '@/stores/settings';
import { useReaderBarStore } from '@/stores/readerBar';
import { useBooksStore } from '@/stores/books';
import { booksRowOf } from '@/components/books/libraryModel';
import { opensFullView } from '@/lib/reader-mode';
import { useResolvedView } from '@/lib/view-scope';
import type { ViewSelection } from '@/hooks/useViewNavigation';
import { DockedBar } from './DockedBar';
import { BooksPane, ReadingPane, type PaneActions } from './panes';
import { ListenPane } from '@/components/listen/ListenPane';
import { WatchPane } from '@/components/watch/WatchPane';
import { Band } from '@/components/player/Band';
import { FloatPlayer } from '@/components/player/FloatPlayer';
import { LazyTvFloat } from '@/components/tv/LazyTv';
import { Rail } from './Rail';
import { StatusLine } from './StatusLine';
import { SidePanel } from './SidePanel';
import { barInfo, countText, sectionOf, unreadOf, type SectionId } from './paneModel';
import { FrameMotionDriver, snaps } from './frameMotion';
import { usePane } from './usePane';
import { useStageLayoutObserver } from './useStageLayout';
import { paneRowHeight } from '@/lib/list-layout';
import { usePaper } from '@frameer/lib/paper';
import './shell.css';

export interface DesktopShellActions extends PaneActions {
  onSelectView: (view: ViewSelection) => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
}

interface DesktopShellProps {
  actions: DesktopShellActions;
  list: ReactNode;
  reader?: ReactNode;
  viewScopeKey: string;
  /** Section tools that live in the bar (Books' upload). */
  barActions?: ReactNode;
  hidden?: boolean;
}

/** The docked pane waits one frame when it docks into a moving frame: its first frame is the story leaving and the list widening, and the pane (a few hundred nodes) is clipped to a sliver of the card then anyway. Not on the first mount, and not where the frame snaps. */
function DockedPane({ defer, children }: { defer: boolean; children: ReactNode }) {
  const [ready, setReady] = useState(!defer);
  useEffect(() => {
    if (ready) return;
    const frame = requestAnimationFrame(() => startTransition(() => setReady(true)));
    return () => cancelAnimationFrame(frame);
  }, [ready]);
  return ready ? children : null;
}

function PaneFor({ section, actions }: { section: SectionId; actions: PaneActions }) {
  if (section === 'books') return <BooksPane actions={actions} />;
  if (section === 'today') return null;
  if (section === 'listen') return <ListenPane actions={actions} />;
  if (section === 'watch') return <WatchPane actions={actions} />;
  return <ReadingPane actions={actions} />;
}

/** ⌘\ (Ctrl+\) and "[" collapse or restore the docked pane, and open or close the floating one. On Today (no pane) both do nothing here and "[" moves between sections: `bracketToggles` is false then. */
function usePaneShortcut(toggle: () => void, bracketToggles: boolean) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = isTypingTarget(event.target);
      const chord = (event.metaKey || event.ctrlKey) && (event.key === '\\' || event.code === 'Backslash');
      const bracket = bracketToggles && event.key === '[' && !event.metaKey && !event.ctrlKey && !event.altKey && !typing;
      if (chord || bracket) {
        event.preventDefault();
        toggle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle, bracketToggles]);
}

export function DesktopShell({ actions, list, reader, viewScopeKey, barActions, hidden }: DesktopShellProps) {
  usePaper();
  const pane = usePane();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
  }, []);
  const frameRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const stageLayout = useStageLayoutObserver(stageRef);

  const filter = useEntriesStore(useShallow((s) => ({ feedId: s.feedId, categoryId: s.categoryId, starred: s.starred, status: s.status, mediaType: s.mediaType, viewId: s.viewId })));
  const total = useEntriesStore((s) => s.total);
  const feeds = useFeedsStore((s) => s.feeds);
  const categories = useFeedsStore((s) => s.categories);
  const counters = useFeedsStore((s) => s.counters);
  const { layout, open: openMode } = useResolvedView(viewScopeKey);
  const density = useSettingsStore((s) => s.density);
  const eink = useSettingsStore((s) => s.einkMode);
  const lifted = useReaderBarStore((s) => s.liftedEntryId !== null);

  const section = sectionOf(filter);
  // The Feeds view is a table in the Reading section: no Unread/All, layouts or status line.
  const reading = section === 'feeds' && filter.mediaType !== 'feeds';
  // A story over the Reading views shows beside the list, or in the full-view slot (Full screen, e-ink, lifted).
  const isToday = filter.mediaType === 'today';
  // Listen and Watch draw their own bar and foot line, as Today does: no DockedBar, no status line.
  const ownsBar = isToday || section === 'listen' || section === 'watch';
  const settings = useSettingsRoute();
  usePaneShortcut(pane.toggle, settings.open || !isToday);
  const readerShown = !!reader && (filter.mediaType === 'all' || filter.mediaType === 'readlater' || isToday);
  // A story from Today always opens full screen: the edition stays under it, so Close lands on the same page.
  const fullView = readerShown && opensFullView({ open: isToday ? 'full' : openMode, eink, lifted, phoneShell: false });
  const storyOpen = readerShown && !fullView;

  const books = useBooksStore(useShallow((s) => ({ view: s.view, status: s.libraryStatus, author: s.libraryAuthor, series: s.librarySeries, collection: s.collections.find((c) => c.id === s.libraryCollection)?.name ?? null })));
  const viewName = useViewsStore((s) => s.views.find((v) => v.id === filter.viewId)?.name);
  const info = barInfo(filter, feeds, categories, { docked: pane.docked, booksRow: booksRowOf(books) }, viewName);
  const viewUnread = useViewsStore((s) => (filter.viewId ? s.counts[filter.viewId] ?? null : null));
  const unread = filter.viewId ? viewUnread : unreadOf(filter, counters, feeds);
  const count = countText(unread, filter.mediaType === 'readlater' ? total : null);

  const paneNode = settings.open ? <SettingsPane /> : <PaneFor section={section} actions={actions} />;
  // The status line sits under the wide list; the list layout owns the stage width itself.
  const showStatus = !storyOpen && reading && !isToday && layout === 'list';

  return (
    <div
      ref={frameRef}
      className={`lh-frame lh-paper${hidden ? ' pointer-events-none opacity-0' : ''}`}
      data-testid="desktop-shell"
      data-pane={pane.docked ? 'docked' : 'tucked'}
      data-stage-layout={stageLayout}
      style={{ '--lh-pr-h': `${paneRowHeight(density)}px` } as React.CSSProperties}
    >
      <FrameMotionDriver frameRef={frameRef} stageRef={stageRef} docked={pane.docked} />
      <aside aria-label="Sidebar" className="lh-side">
        <Rail section={settings.open ? null : section} onSelectView={actions.onSelectView} onOpenSearch={actions.onOpenSearch} />
        {/* The docked pane is the card's left part: the stage card squares its left corners against it (shell.css). */}
        {pane.docked ? (
          <div className="lh-side-pane lh-card lh-paper">
            {/* eslint-disable-next-line react-hooks/refs -- `mounted` flips after the first commit and is read only on later renders; it never needs to cause one */}
            <DockedPane defer={mounted.current && !snaps()}>{paneNode}</DockedPane>
          </div>
        ) : null}
      </aside>
      {/* A story stays open behind the float (Escape only closes the float); rows opt in to closing it with data-pane-link. Frameer places it on the card's left edge (62 px); `lh-float-pane` only adds e-ink's outline, and is not `lh-float`, the floating video window's class, whose 16:9 ratio cut the pane short. */}
      <FloatingPane pane={pane} testId="floating-pane" ignore='[data-testid="rail"]' stopEscape followSelector="[data-pane-link]" className="lh-float-pane">
        {paneNode}
      </FloatingPane>

      <div ref={stageRef} className="lh-stage lh-card lh-paper" data-layout={stageLayout}>
        {settings.open ? (
          settings.section ? (
            <SettingsStage section={settings.section} paneDocked={pane.docked} />
          ) : (
            <Navigate to="/settings/$section" params={{ section: FIRST_SETTINGS_SECTION }} replace />
          )
        ) : (
          <>
            <div className="lh-stage-main" data-reading={storyOpen}>
              <div className="lh-stage-list">
                <div className="lh-stage-listbody">
                  <ViewTransition transitionKey={viewScopeKey}>{list}</ViewTransition>
                </div>
                {showStatus ? <StatusLine /> : null}
              </div>
              {storyOpen ? <div className="lh-stage-story">{reader}</div> : null}
            </div>
            <SidePanel />
            {ownsBar ? null : <DockedBar info={info} count={count} filter={filter} storyOpen={storyOpen} reading={reading} viewScopeKey={viewScopeKey} actions={barActions} />}
            {/* The full view fills the stage card, not the window: the rail stays, and the pane is tucked into it. */}
            {fullView ? (
              <div className="lh-full" data-testid="full-view">
                {reader}
              </div>
            ) : null}
          </>
        )}
      </div>
      {/* The band row: under the card (pane and stage), no height while nothing plays. */}
      <div className="lh-band-slot" data-band-slot>
        <Band />
      </div>
      {/* A video away from its page floats over the stage (the default; FloatPlayer), else it sits in the band. */}
      <FloatPlayer />
      {/* Live broadcasts away from their page float the same way (TvFloat), when the setting is on. */}
      <LazyTvFloat />
    </div>
  );
}
