/**
 * @file EntryList.tsx
 * @description The scrolling list of a Reading view in its Layout (List or Cards, lib/view-scope), with the empty states, pull to refresh and the load-more trigger.
 * It arranges the stories (lib/arrange): a Front page (All feeds, a folder, a feed, unless the view picks Plain list) sets them under time headers and, when there is room, lifts a lead out on top on a list at least 560 px wide (WIDE_MIN_WIDTH), one compact row in the List layout (the hero and minis in Cards), none on the phone, and none while "Pictures and excerpts" hides pictures. The lead is decided while nothing is open and published (stores/frontLead) so J and K walk it first; while a story is open the lead is empty, so the order the reader walks matches the list beside it.
 * Used by: routes/_app.
 */

import { ArtImg } from '@/components/ui/ArtImg';
import { Fragment, memo, useRef, useEffect, useLayoutEffect, useMemo, useState, useCallback } from 'react';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { AlsoIn } from './EntryCard';
import { LineIcon } from '@/icons/LineIcon';
import { cn, getExcerpt, extractFirstImage, formatRelativeTime, formatReadingTime } from '@/lib/utils';
import { arrangeStories, frontLead, type Arrange } from '@/lib/arrange';
import { entryPicture } from '@/lib/entry-meta';
import { LEAD_COUNT, LIST_LEAD_COUNT } from '@/lib/lead';
import { useFrontLeadStore } from '@/stores/frontLead';
import { StoryList, WIDE_MIN_WIDTH } from './StoryList';
import { LeadBlock } from './LeadBlock';
import { useListGestures } from './useListGestures';
import { SelectionPill } from './SelectionPill';
import './entries.css';
import { ALSO_FOLD_CHANGED, everySourceShown, foldAlso } from '@/lib/also-fold';
import { FeedIcon } from '@/components/feeds/FeedIcon';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { StoryArt } from '@/components/ui/StoryArt';
import { PullToRefreshIndicator } from '@/components/layout/PullToRefreshIndicator';
import type { Entry } from '@/types/api';
import type { ViewMode } from '@/stores/settings';
import { useEntriesStore } from '@/stores/entries';
import { useSettingsStore } from '@/stores/settings';
import { excerptLines } from '@/lib/list-layout';
import { storyOfEntry } from '@/lib/pictures/storyRef';
import { EmptyState, EmptyButton } from '@/components/ui/EmptyState';
import { formatClock, getLastReadAt, getReadToday } from '@/lib/read-today';

interface EntryListProps {
  entries: Entry[];
  selectedEntry?: Entry | null;
  isLoading: boolean;
  isLoadingMore?: boolean;
  isRefetching?: boolean;
  hasMore: boolean;
  title?: string;
  count?: number;
  onSelectEntry: (entry: Entry) => void;
  onLoadMore: () => void;
  onRefresh?: () => Promise<void>;
  onMarkAsRead?: (entryId: string) => void;
  onMarkAsUnread?: (entryId: string) => void;
  onBack?: () => void;
  viewMode?: ViewMode;
  /** Front page or Plain list (lib/view-scope resolveArrange); only All feeds, folders and feeds are ever a front page. */
  arrange?: Arrange;
  /** The view's scope key, which the published lead belongs to. */
  scopeKey?: string;
  /** Show the Continue row above the list (All feeds; the list also needs a wide stage and nothing open). */
  continueRow?: boolean;
  /** Shown above the rows and scrolls away with them (a feed's front page). */
  header?: React.ReactNode;
  showImages?: boolean;
  /** Which empty state to show when there is nothing to list: decided by the view, never by its title. */
  emptyVariant?: 'today' | 'readLater' | 'feed' | 'follow';
  /** Name of the feed or category being viewed, for the compact 'Nothing new in ...' row. */
  emptyFeedTitle?: string;
  onGoToToday?: () => void;
  onFollowSite?: () => void;
  onImportOpml?: () => void;
  /** Shows read stories from the caught-up card. */
  onShowRead?: () => void;
}

/** How far before the foot the next page is requested. */
const LOAD_AHEAD = '2400px 0px';

// Card View Item Component
const CardItem = memo(function CardItem({ 
  entry, 
  isSelected, 
  onSelect, 
  showImages = true,
  excerptLines = 3,
}: { 
  entry: Entry; 
  isSelected: boolean; 
  onSelect: (entry: Entry) => void;
  showImages?: boolean;
  excerptLines?: number;
}) {
  const [imageError, setImageError] = useState(false);
  const isUnread = entry.status === 'unread';
  const showReadingTime = useSettingsStore((s) => s.showReadingTime);
  const imageUrl = showImages ? (entry.image_url || extractFirstImage(entry.content)) : null;
  const excerpt = getExcerpt(entry.content, excerptLines * 60);
  
  const displayThumb = !imageError ? imageUrl : null;
  
  return (
    <article
      data-entry-id={entry.id}
      tabIndex={0}
      onClick={() => onSelect(entry)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) onSelect(entry);
      }}
      className={cn(
        'group lh-card-item transition-colors duration-200',
      )}
      data-selected={isSelected}
      data-read={!isUnread}
    >
      {/* Cover Image */}
      {displayThumb && (
        <div className="lh-card-pic aspect-[16/10] bg-[var(--color-surface-inset)] overflow-hidden relative">
          <ArtImg
            src={displayThumb}
            kind={displayThumb === entry.image_url ? 'entry' : undefined}
            id={entry.id}
            px={400}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            loading="lazy"
            onError={() => setImageError(true)}
          />
          
        </div>
      )}
      
      {/* No picture: a clay object for the story's topic, on the feed's hue, fills the slot */}
      {!displayThumb && showImages && (
        <div className="lh-card-pic aspect-[16/10] overflow-hidden">
          <StoryArt story={storyOfEntry(entry)} />
        </div>
      )}

      {/* Content */}
      <div className="lh-card-body p-4">
        <div className="flex items-center gap-2 mb-2">
          {isUnread && <span className="w-2 h-2 rounded-full bg-[var(--color-accent-fg)]" />}
          <FeedIcon feedId={entry.feed_id} iconId={entry.feed?.icon?.icon_id} size={14} className="rounded-sm" />
          <span className="text-xs text-[var(--color-text-tertiary)] truncate">{entry.feed?.title}</span>
          {!isUnread && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[color-mix(in_srgb,var(--color-surface-primary)_86%,transparent)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-text-secondary)]">
              <LineIcon name="check" size={10} />
              Read
            </span>
          )}
        </div>
        
        <h3 className={cn(
          'text-sm leading-snug line-clamp-2 mb-2',
          isUnread ? 'font-semibold text-[var(--ink)]' : 'font-medium text-[var(--ink-2)]'
        )}>{entry.title}</h3>
        
        {excerpt && excerptLines > 0 && (
          <p className="lh-card-ex text-sm text-[var(--color-text-tertiary)] leading-relaxed mb-2"
            style={{ display: '-webkit-box', WebkitLineClamp: excerptLines, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {excerpt}
          </p>
        )}
        
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-[var(--color-text-tertiary)]">
            <span>{formatRelativeTime(entry.published_at)}</span>
            {showReadingTime && entry.reading_time > 0 && (
              <><span>·</span><span>{formatReadingTime(entry.reading_time)}</span></>
            )}
          </div>
          
        </div>
        <AlsoIn entry={entry} wide={false} />
      </div>
    </article>
  );
});

export function EntryList({
  entries: allEntries,
  selectedEntry,
  isLoading,
  isLoadingMore = false,
  isRefetching,
  hasMore,
  title,
  onSelectEntry,
  onLoadMore,
  onRefresh,
  viewMode: requestedMode = 'list',
  arrange = 'plain',
  scopeKey = '',
  continueRow = false,
  header,
  showImages = true,
  emptyVariant = 'today',
  emptyFeedTitle,
  onGoToToday,
  onFollowSite,
  onImportOpml,
  onShowRead,
}: EntryListProps) {
  // While a story is open beside the list the list draws compact rows whatever the Layout (Cards return when the story closes), so more than a story and a half shows in the narrow list.
  const viewMode: ViewMode = selectedEntry && requestedMode === 'cards' ? 'list' : requestedMode;
  // How many the server still holds beyond what is loaded (the count the foot of the list names).
  const remaining = useEntriesStore((st) => Math.max(st.total - st.offset, 0));
  const listRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  // "Pictures and excerpts" off: no excerpt lines at all (0 hides the excerpt block).
  const showExcerpts = useSettingsStore((s) => s.showExcerpts);
  const density = useSettingsStore((s) => s.density);
  // Cards show 2, 3 or 5 lines of excerpt by density.
  const cardsExcerptLines = showExcerpts ? excerptLines(density) : 0;
  const einkMode = useSettingsStore((s) => s.einkMode);
  // E-ink lists page instead of scrolling (StoryList): the container does not scroll and the load-more trigger gives way to the pager.
  const pagedList = einkMode && viewMode === 'list';

  // The arrangement (lib/arrange). The lead needs room: measured on the scroll container, as StoryList measures it.
  const isMobile = useIsMobile();
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const storyOpen = !!selectedEntry;
  // One story, every source: later rows of a story told by several feeds fold into the first (lib/also-fold).
  const [everySource, setEverySource] = useState(everySourceShown);
  useEffect(() => {
    const sync = () => setEverySource(everySourceShown());
    window.addEventListener(ALSO_FOLD_CHANGED, sync);
    return () => window.removeEventListener(ALSO_FOLD_CHANGED, sync);
  }, []);
  const entries = useMemo(() => (everySource ? allEntries : foldAlso(allEntries)), [everySource, allEntries]);
  // List: one larger row; Cards: the hero and three minis; the phone and the list beside an open story: none.
  const leadCount = arrange !== 'front' || !showImages || isMobile ? 0 : width < WIDE_MIN_WIDTH ? 0 : viewMode === 'list' ? LIST_LEAD_COUNT : LEAD_COUNT;
  // Decided while nothing is open; a story open means a narrow list with no lead (published empty, so J and K walk what the list shows).
  const leadIds = useMemo(() => (storyOpen ? [] : frontLead(entries, leadCount, (e) => !!entryPicture(e))), [storyOpen, entries, leadCount]);
  useEffect(() => {
    useFrontLeadStore.getState().publish(scopeKey, leadIds);
  }, [leadIds, scopeKey]);
  const arrangement = useMemo(() => arrangeStories(entries, arrange, leadIds), [entries, arrange, leadIds]);
  const leadBlock = arrangement.lead;
  const groups = arrangement.groups;
  const orderedIds = useMemo(() => arrangement.order.map((e) => e.id), [arrangement]);
  const cardGestures = useListGestures(orderedIds, selectedEntry?.id, onSelectEntry);

  // Pull-to-refresh
  const defaultRefresh = useCallback(async () => {}, []);
  const { pullDistance, isRefreshing: isPTRRefreshing, isPulling, progress } = usePullToRefresh({
    scrollRef: listRef,
    onRefresh: onRefresh || defaultRefresh,
    enabled: !!onRefresh,
  });

  // Infinite scroll with Intersection Observer: the next page is asked for about three screens before the foot, so a fast scroll does not reach the end and wait (and the foot does not jump away under the pointer).
  // Not while the first page is being fetched again (stores/entries refuses more then); the observer comes back when it lands.
  useEffect(() => {
    if (!hasMore || isLoading || isLoadingMore || isRefetching) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          onLoadMore();
        }
      },
      { root: listRef.current, rootMargin: LOAD_AHEAD }
    );

    if (loadMoreRef.current) {
      observer.observe(loadMoreRef.current);
    }

    return () => observer.disconnect();
  }, [hasMore, isLoading, isLoadingMore, isRefetching, onLoadMore]);

  // Close returns to the list: focus the card that was open, as StoryList does for rows. The Narrow layout hides the list while a story is open, so wait a frame.
  const lastSelectedCard = useRef<string | null>(null);
  useEffect(() => {
    if (selectedEntry) {
      lastSelectedCard.current = selectedEntry.id;
      return;
    }
    const id = lastSelectedCard.current;
    if (id == null || viewMode !== 'cards') return;
    const frame = requestAnimationFrame(() => {
      lastSelectedCard.current = null;
      // A card is focusable itself; a lead card holds its title button.
      const card = listRef.current?.querySelector<HTMLElement>(`[data-entry-id="${id}"]`);
      (card?.matches('[tabindex]') ? card : card?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedEntry, viewMode]);

  // Scroll to selected entry when it changes
  const selectedId = selectedEntry?.id;
  useEffect(() => {
    if (viewMode === 'cards' && selectedId && listRef.current) {
      const selectedElement = listRef.current.querySelector(`[data-entry-id="${selectedId}"]`);
      if (selectedElement) {
        selectedElement.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }, [selectedId, viewMode]);

  // Reset scroll position when the title (view) changes
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [title]);

  // Render entries based on view mode
  // Empty states: the view decides which one; a list is never described as "not found".
  const renderEmptyState = () => {
    if (emptyVariant === 'readLater') {
      return (
        <EmptyState
          kind="readLater"
          scene="armchair"
          title="Nothing kept for later"
          testId="empty-read-later"
          className="m-4"
          actions={onGoToToday ? <EmptyButton onClick={onGoToToday}>Back to Today</EmptyButton> : undefined}
        >
          Keep a story with Read later (S) and it waits here, on every device, offline too.
        </EmptyState>
      );
    }
    if (emptyVariant === 'follow') {
      return (
        <EmptyState
          kind="follow"
          scene="postbox"
          title="Follow your first site"
          testId="empty-follow"
          className="m-4"
          actions={
            onFollowSite || onImportOpml ? (
              <>
                {onFollowSite && (
                  <EmptyButton primary onClick={onFollowSite}>
                    Follow a site
                  </EmptyButton>
                )}
                {onImportOpml && <EmptyButton onClick={onImportOpml}>Import OPML</EmptyButton>}
              </>
            ) : undefined
          }
        >
          Paste a site's address and Lighthouse finds its feed for you.
        </EmptyState>
      );
    }
    if (emptyVariant === 'feed') {
      return (
        <EmptyState
          kind="feed"
          scene="cubby"
          title={`Nothing new in ${emptyFeedTitle || 'this feed'}`}
          testId="empty-feed"
          className="m-4"
        >
          New stories show up here as the feed refreshes.
        </EmptyState>
      );
    }
    const readToday = getReadToday();
    const lastAt = getLastReadAt();
    return (
      <EmptyState
        kind="caughtUp"
        scene="folded"
        title="All caught up"
        testId="empty-caught-up"
        className="m-4"
        actions={onShowRead ? <EmptyButton onClick={onShowRead}>Show read stories</EmptyButton> : undefined}
      >
        {readToday > 0
          ? `${readToday} ${readToday === 1 ? 'story' : 'stories'} today${lastAt ? `, the last one at ${formatClock(lastAt)}` : ''}`
          : 'Nothing new right now. New stories arrive as your feeds refresh.'}
      </EmptyState>
    );
  };

  const renderEntries = () => {
    if (viewMode === 'cards') {
      // Use container queries (@sm, @md, @lg) for responsive grid based on container width, not viewport
      // A front page: the lead above the grid, then each time group's header across the grid and its cards (not windowed, as the cards never were).
      return (
        <>
          {leadBlock.length > 0 ? (
            <div className="lh-cards-lead">
              <LeadBlock stories={leadBlock} showExcerpt={showExcerpts} onSelect={onSelectEntry} gestures={cardGestures} />
            </div>
          ) : null}
          <div className="lh-cards-grid grid grid-cols-1 @md:grid-cols-2 @2xl:grid-cols-3 gap-4 p-4" data-compact={isMobile}>
            {groups.map((group) => (
              <Fragment key={group.key}>
                {group.label ? (
                  <h3 className="lh-timegroup col-span-full" data-cards="true">
                    <span className="kick">{group.label}</span>
                    {group.sub ? <span className="sub">{group.sub}</span> : null}
                  </h3>
                ) : null}
                {group.items.map((entry) => (
                  <CardItem
                    key={entry.id}
                    entry={entry}
                    isSelected={selectedEntry?.id === entry.id}
                    onSelect={onSelectEntry}
                    showImages={showImages}
                    excerptLines={isMobile ? 0 : cardsExcerptLines}
                  />
                ))}
              </Fragment>
            ))}
          </div>
        </>
      );
    }

    // Default: the list layout, windowed (rows have fixed heights per density).
    return (
      <StoryList
        entries={entries}
        groups={groups}
        lead={leadBlock}
        selectedId={selectedEntry?.id}
        continueRow={continueRow}
        hasSelection={!!selectedEntry}
        showImages={showImages}
        scrollRef={listRef}
        onSelect={onSelectEntry}
        paging={{ hasMore, isLoadingMore, onLoadMore }}
      />
    );
  };

  return (
    <div className="flex flex-col h-full relative">
      {/* Pull-to-refresh indicator */}
      <PullToRefreshIndicator
        pullDistance={pullDistance}
        isRefreshing={isPTRRefreshing}
        isPulling={isPulling}
        progress={progress}
      />

      {/* Entry List - Scrollable, with padding for floating header */}
      <div 
        ref={listRef}
        data-paged={pagedList ? 'true' : undefined}
        className={cn(
          "flex-1 content-below-header content-above-navbar @container",
          'overflow-y-auto',
        )}
        style={{
          transform: pullDistance > 0 ? `translateY(${pullDistance}px)` : undefined,
          transition: isPulling ? 'none' : 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {isLoading && entries.length === 0 ? (
          /* Skeleton Loading State */
          <div className="divide-y divide-[var(--color-border-subtle)]">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="px-4 py-4 flex items-start gap-3 animate-pulse">
                {/* Feed icon skeleton */}
                <div className="w-5 h-5 rounded bg-[var(--color-surface-inset)] flex-shrink-0" />
                <div className="flex-1 min-w-0 space-y-2">
                  {/* Title skeleton - two lines */}
                  <div className="h-3.5 bg-[var(--color-surface-inset)] rounded w-[85%]" />
                  <div className="h-3.5 bg-[var(--color-surface-inset)] rounded w-[60%]" />
                  {/* Meta row skeleton */}
                  <div className="flex items-center gap-2 mt-1">
                    <div className="h-2.5 bg-[var(--color-surface-inset)] rounded w-20" />
                    <div className="h-2.5 bg-[var(--color-surface-inset)] rounded w-12" />
                  </div>
                  {/* Excerpt skeleton */}
                  <div className="h-2.5 bg-[var(--color-surface-inset)] rounded w-[90%] mt-1" />
                  <div className="h-2.5 bg-[var(--color-surface-inset)] rounded w-[70%]" />
                </div>
              </div>
            ))}
          </div>
        ) : entries.length === 0 && !isRefetching ? (
          renderEmptyState()
        ) : (
          <>
            {header}
            {renderEntries()}
            
            {/* Load More Trigger */}
            {hasMore && !pagedList && (
              <div 
                ref={loadMoreRef}
                className="h-[84px] flex items-center justify-center"
              >
                {isLoadingMore ? (
                  <div className="flex items-center gap-2 text-sm text-[var(--color-text-tertiary)]">
                    <LineIcon name="refresh" className="animate-spin" size={14} />
                    <span>Loading more...</span>
                  </div>
                ) : (
                  <button
                    onClick={onLoadMore}
                    className={cn(
                      'px-4 py-2 text-sm rounded-lg transition-colors',
                      'text-[var(--color-accent-fg)] hover:bg-[var(--color-surface-hover)]'
                    )}
                  >
                    {remaining > 0 ? `Load more · ${remaining.toLocaleString('en-GB')} left` : 'Load more'}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
      
      <SelectionPill />

    </div>
  );
}
