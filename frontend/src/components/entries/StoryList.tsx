/**
 * @file StoryList.tsx
 * @description The list layout of the entry list: rows with fixed heights per density, windowed so a thousand stories render a screenful of rows. On All feeds (wide stage, nothing open) the Continue row sits above it. The groups and the lead come from EntryList (lib/arrange): a front page has the lead block on top (with Continue, in the same top block) and the rows under their time headers, which are virtual rows of their own, inline and not sticky; a plain list is one run of rows.
 * The scroll container belongs to EntryList; this component reads its scroll position and size, and scrolls it to keep the selected row in view (j/k).
 * Under e-ink the list does not scroll: it pages, one screenful per page, with Previous / Next in a footer, PageDown / PageUp / Space / the arrow keys, and "1 / 9" published for the bars (stores/einkPages). j/k selection carries the list to the page its row is on. The pages come from lib/eink-pages.
 * Used by: EntryList (viewMode 'list').
 */
/* eslint-disable react-refresh/only-export-components -- the list exports its row helpers beside the component; hot reload falls back to a full reload */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { pageOfItem, paginateItems } from '@/lib/eink-pages';
import { LIST_TAIL, layoutList, rowHeight, scrollToReveal, visibleRange, type ListGroup } from '@/lib/list-layout';
import { useEinkPagesStore } from '@/stores/einkPages';
import { useSettingsStore } from '@/stores/settings';
import type { Entry } from '@/types/api';
import { EntryCard } from './EntryCard';
import { ContinueRow } from './ContinueRow';
import { LeadBlock } from './LeadBlock';
import { useListGestures } from './useListGestures';
import { MARKED_ALL_READ, sweepDelay, sweepDuration, SWEEP_MAX_ROWS, type MarkedAllReadDetail } from '@/lib/marked-sweep';
import { SwipeOnPhone } from '@/components/shell/mobile/SwipeRow';

/** From this width on the list is the Home stage (84px thumbnails, room for the lead block); narrower it is the Reader/phone list. */
export const WIDE_MIN_WIDTH = 560;

interface StoryListProps {
  /** Every story of the view (the Continue row looks for started ones among them). */
  entries: Entry[];
  /** The rows, in groups (lib/arrange): one unlabelled group for a plain list. */
  groups: ListGroup<Entry>[];
  /** The lead block on top of a front page; empty when there is none (EntryList decides). */
  lead: Entry[];
  selectedId?: string | null;
  /** Show the Continue row at the top (All feeds). It also needs a wide stage and nothing open. */
  continueRow: boolean;
  /** A story is open (so the list is not the whole stage). */
  hasSelection: boolean;
  showImages: boolean;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onSelect: (entry: Entry) => void;
  /** More stories on the server: the last page's Next loads them. */
  paging?: { hasMore: boolean; isLoadingMore: boolean; onLoadMore: () => void };
}

/** Height of the Previous / Next footer of a paged list. */
const PAGER_HEIGHT = 52;

/** The height one page of the list may use: the container's content box less the footer (0 until measured, or when not paging). */
function usePageArea(ref: React.RefObject<HTMLDivElement | null>, enabled: boolean): number {
  const [area, setArea] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      setArea(Math.max(0, el.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0) - PAGER_HEIGHT));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, enabled]);
  return area;
}

/** Width of the scroll container, kept current. */
function useContainerWidth(ref: React.RefObject<HTMLDivElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

export function StoryList({ entries, groups, lead, selectedId, continueRow, hasSelection, showImages, scrollRef, onSelect, paging }: StoryListProps) {
  const paged = useSettingsStore((s) => s.einkMode);
  const density = useSettingsStore((s) => s.density);
  const showExcerpts = useSettingsStore((s) => s.showExcerpts);
  const isMobile = useIsMobile();
  const width = useContainerWidth(scrollRef);
  const wide = !isMobile && width >= WIDE_MIN_WIDTH;
  const compact = density === 'compact';

  const rowH = rowHeight(density, isMobile);
  const model = useMemo(() => layoutList(groups, rowH), [groups, rowH]);

  // E-ink paging: where each page starts, and which one is showing.
  const area = usePageArea(scrollRef, paged);
  // The top block (Continue, then the lead) sits above the list; the first page gives up its height. It is measured while it is on screen, so Continue arriving late still moves the page breaks.
  const topRef = useRef<HTMLDivElement>(null);
  const onFirstPage = useRef(true);
  const [topH, setTopH] = useState(0);
  useLayoutEffect(() => {
    const el = topRef.current;
    if (!paged || !el) {
      setTopH(0);
      return;
    }
    const measure = () => {
      if (onFirstPage.current) setTopH(el.offsetHeight > 0 ? el.offsetHeight + 2 : 0);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [paged, width, lead]);
  const starts = useMemo(
    () =>
      paged && area > 0
        ? paginateItems(
            model.items.map((i) => ({ height: i.height, header: i.kind === 'header' })),
            area,
            Math.max(area - topH, rowH),
          )
        : [0],
    [paged, area, topH, model, rowH],
  );
  const [page, setPage] = useState(0);
  const lastPage = starts.length - 1;
  const current = Math.min(page, lastPage);
  const growTo = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const go = useCallback(
    (delta: number) => {
      // The row that had focus leaves with its page: keep the keys (PageUp/PageDown) on the list.
      requestAnimationFrame(() => {
        if (!document.activeElement || document.activeElement === document.body) rootRef.current?.focus({ preventScroll: true });
      });
      if (delta > 0 && current >= lastPage) {
        if (paging?.hasMore && !paging.isLoadingMore) {
          growTo.current = lastPage + 1;
          paging.onLoadMore();
        }
        return;
      }
      setPage(Math.min(Math.max(current + delta, 0), lastPage));
    },
    [current, lastPage, paging],
  );

  // A load from the last page's Next brings the next page into view once it exists.
  useEffect(() => {
    if (growTo.current != null && starts.length > growTo.current) {
      setPage(growTo.current);
      growTo.current = null;
    }
  }, [starts]);

  useEffect(() => {
    if (!paged || area === 0) return;
    useEinkPagesStore.getState().publish(current + 1, starts.length);
  }, [paged, area, current, starts.length]);
  useEffect(() => () => useEinkPagesStore.getState().clear(), []);

  // The window: which items to render, from the container's scroll position.
  const listRef = useRef<HTMLDivElement>(null);
  const modelRef = useRef(model);
  useLayoutEffect(() => { modelRef.current = model; });
  const [range, setRange] = useState<[number, number]>([0, 24]);

  /** Where the list starts inside the scroll container's content. */
  const listOffset = useCallback(() => {
    const container = scrollRef.current;
    const list = listRef.current;
    if (!container || !list) return 0;
    return list.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
  }, [scrollRef]);

  // The list's offset as last measured. Measuring it forces a layout, and right after a commit that changed the page
  // (the reader opening beside the list) that layout is the whole page's: the layout effect below uses this value and
  // measures afresh in the next frame, when the browser lays out anyway.
  const offsetRef = useRef(0);
  const update = useCallback((fresh = true) => {
    const container = scrollRef.current;
    if (!container) return;
    if (fresh) offsetRef.current = listOffset();
    const next = visibleRange(modelRef.current, container.scrollTop - offsetRef.current, container.clientHeight);
    setRange((prev) => (prev[0] === next[0] && prev[1] === next[1] ? prev : next));
  }, [listOffset, scrollRef]);

  const mounted = useRef(false);
  useLayoutEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      update();
      return;
    }
    update(false);
    const frame = requestAnimationFrame(() => update());
    return () => cancelAnimationFrame(frame);
  }, [update, model, width]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onScroll) : null;
    observer?.observe(container);
    return () => {
      container.removeEventListener('scroll', onScroll);
      observer?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [scrollRef, update]);

  // Close returns to the list: reveal the row that was open and focus it. The Narrow layout hides the list while a story is open, so wait a frame for it to be laid out.
  const lastSelected = useRef<string | null>(null);
  useEffect(() => {
    if (selectedId != null) {
      lastSelected.current = selectedId;
      return;
    }
    const id = lastSelected.current;
    const container = scrollRef.current;
    if (id == null || !container) return;
    const frame = requestAnimationFrame(() => {
      lastSelected.current = null;
      const row = container.querySelector<HTMLElement>(`[data-entry-id="${id}"]`);
      // A row is focusable itself; a card holds its title button.
      (row?.matches('[tabindex]') ? row : row?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
      const item = modelRef.current.items.find((i) => i.kind === 'row' && i.item.id === id);
      if (!item || paged) return;
      const style = getComputedStyle(container);
      const padTop = parseFloat(style.paddingTop) || 0;
      const padBottom = parseFloat(style.paddingBottom) || 0;
      const target = scrollToReveal({ top: listOffset() + item.top - padTop, height: item.height + padTop + padBottom }, container.scrollTop, container.clientHeight);
      if (target != null) container.scrollTo({ top: target, behavior: 'auto' });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId, scrollRef, listOffset, paged]);

  // Keep the selected row in view (j/k and clicks), below the docked bar and above the bottom inset.
  useEffect(() => {
    const container = scrollRef.current;
    if (!container || selectedId == null) return;
    if (paged) {
      // No scrolling: j/k and clicks carry the list to the page the row is on.
      const at = modelRef.current.items.findIndex((i) => i.kind === 'row' && i.item.id === selectedId);
      if (at >= 0) setPage(pageOfItem(starts, at));
      return;
    }
    const item = modelRef.current.items.find((i) => i.kind === 'row' && i.item.id === selectedId);
    if (!item) return;
    const style = getComputedStyle(container);
    const padTop = parseFloat(style.paddingTop) || 0;
    const padBottom = parseFloat(style.paddingBottom) || 0;
    const top = listOffset() + item.top - padTop;
    const target = scrollToReveal({ top, height: item.height + padTop + padBottom }, container.scrollTop, container.clientHeight);
    if (target != null) container.scrollTo({ top: target, behavior: 'auto' });
  }, [selectedId, scrollRef, listOffset, paged, starts]);

  const [start, end] = paged ? [starts[current] ?? 0, starts[current + 1] ?? model.items.length] : range;
  const slice = model.items.slice(start, end);
  const base = paged ? (model.items[start]?.top ?? 0) : 0;
  useLayoutEffect(() => { onFirstPage.current = current === 0; });
  const showContinue = continueRow && wide && !hasSelection && (!paged || current === 0);
  // The lead is the first screen's (the first page's on e-ink) and scrolls away with it.
  const showLead = lead.length > 0 && (!paged || current === 0);

  // Mark all read (Delight vignette 2): the rows it marked slide away top to bottom, 30 ms apart. The store takes them out of the list when the last one has gone.
  const [clearing, setClearing] = useState<ReadonlyMap<string, number>>(() => new Map());
  const drawnIds = useRef<string[]>([]);
  useLayoutEffect(() => { drawnIds.current = slice.flatMap((i) => (i.kind === 'row' ? [i.item.id] : [])); });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onSwept = (event: Event) => {
      const { ids } = (event as CustomEvent<MarkedAllReadDetail>).detail;
      const marked = new Set(ids);
      const next = new Map<string, number>();
      for (const id of drawnIds.current) if (marked.has(id) && next.size < SWEEP_MAX_ROWS) next.set(id, next.size);
      if (next.size === 0) return;
      setClearing(next);
      clearTimeout(timer);
      timer = setTimeout(() => setClearing(new Map()), sweepDuration(ids.length) + 100);
    };
    window.addEventListener(MARKED_ALL_READ, onSwept);
    return () => {
      window.removeEventListener(MARKED_ALL_READ, onSwept);
      clearTimeout(timer);
    };
  }, []);

  const onPagerKey = (event: React.KeyboardEvent) => {
    if (!paged || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key;
    let delta = 0;
    if (key === 'PageDown' || key === 'ArrowRight' || key === 'ArrowDown') delta = 1;
    else if (key === 'PageUp' || key === 'ArrowLeft' || key === 'ArrowUp') delta = -1;
    else if (key === ' ') delta = event.shiftKey ? -1 : 1;
    if (delta === 0) return;
    event.preventDefault();
    if (event.type === 'keydown') go(delta);
  };

  // The stories in the order the list shows them (the lead, then the rows), for Shift-click ranges and "Mark everything above".
  const orderedIds = useMemo(
    () => [...lead.map((e) => e.id), ...model.items.flatMap((i) => (i.kind === 'row' ? [i.item.id] : []))],
    [lead, model],
  );
  const gestures = useListGestures(orderedIds, selectedId, onSelect);

  return (
    <div ref={rootRef} tabIndex={paged ? -1 : undefined} className="lh-listcol" data-wide={wide} data-testid="story-list" data-paged={paged ? 'true' : undefined} onKeyDown={paged ? onPagerKey : undefined} onKeyUp={paged ? onPagerKey : undefined}>
      {showContinue || showLead ? (
        <div ref={topRef} className="lh-list-top" data-lead={showLead}>
          {showContinue ? <ContinueRow entries={entries} onSelect={onSelect} /> : null}
          {showLead ? <LeadBlock stories={lead} compact showExcerpt={showExcerpts} onSelect={onSelect} gestures={gestures} /> : null}
        </div>
      ) : null}
      <div ref={listRef} className="lh-vlist" style={{ height: paged ? Math.max(area - (current === 0 ? topH : 0), 0) : model.height + LIST_TAIL }}>
        {slice.map((item) =>
          item.kind === 'header' ? (
            <div key={item.key} className="lh-vi header" style={{ top: item.top - base, height: item.height }}>
              <h3 className="lh-timegroup" data-wide={wide}>
                <span className="kick">{item.label}</span>
                {item.sub ? <span className="sub">{item.sub}</span> : null}
              </h3>
            </div>
          ) : (
            <div
              key={item.key}
              className="lh-vi row"
              data-clearing={clearing.has(item.item.id) && item.item.status !== 'unread' ? 'true' : undefined}
              style={{ top: item.top - base, height: item.height, ['--i' as string]: clearing.has(item.item.id) ? `${sweepDelay(clearing.get(item.item.id) ?? 0)}ms` : undefined }}
            >
              <SwipeOnPhone phone={isMobile} entry={item.item}>
              <EntryCard
                entry={item.item}
                isSelected={selectedId === item.item.id}
                wide={wide}
                phone={isMobile}
                compact={compact}
                showExcerpt={showExcerpts}
                showImage={showImages}
                first={item.first}
                last={item.last}
                onSelect={onSelect}
                gestures={gestures}
              />
              </SwipeOnPhone>
            </div>
          ),
        )}
      </div>
      {paged ? (
        <div className="lh-pager" data-testid="eink-pager">
          <button type="button" onClick={() => go(-1)} disabled={current === 0}>
            Previous
          </button>
          <span aria-live="polite">
            {current + 1} / {starts.length}
          </span>
          <button type="button" onClick={() => go(1)} disabled={current >= lastPage && !(paging?.hasMore && !paging.isLoadingMore)}>
            {current >= lastPage && paging?.hasMore ? 'Load more' : 'Next'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
