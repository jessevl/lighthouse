/**
 * useArticlePagination — encapsulates all horizontal-scroll pagination logic
 * for the ArticleReader: page measurement, navigation, animation, snap
 * correction and nav-state tracking.
 *
 * The room the pages are laid out in is the scroller's clientWidth less the article's two 24px gutters (the Auto-columns rule,
 * resolveColumns). While the desktop frame eases (pane docking or tucking, 320 ms: components/shell/frameMotion) the scroller is
 * resized on every frame; the observer stays quiet then and measures once when the frame settles, so the pages re-flow once.
 */

import { useState, useCallback, useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { isSwipeFlick } from '@/components/reader/swipe-follow';
import { resolveColumns } from '@/lib/typography';
import { isFrameMoving, useFrameMoving } from '@/components/shell/frameMotion';
import { useReaderFlowStore } from '@/stores/readerFlow';
import { sectionTicks, type SectionTick } from '@/lib/section-ticks';

const ARTICLE_PAGE_GAP_PX = 40;
/** The narrowest side gutter of the page, either side (the article's padding). */
const ARTICLE_MIN_GUTTER_PX = 24;
const PAGINATION_SCROLL_ANIMATION_MS = 220;

export interface PageNavState {
  canPrev: boolean;
  canNext: boolean;
  currentPage: number;
  totalPages: number;
  /** The story's real columns, without the blank filler of the last spread (the footer's "of 12"). */
  columnTotal: number;
}

interface UseArticlePaginationOptions {
  entryId: string;
  isPaginated: boolean;
  einkMode: boolean;
  scrollRef: React.RefObject<HTMLElement | null>;
  /** The reader's choice; Auto and Two resolve against the room the page has (resolveColumns). */
  columnCount: 'auto' | 1 | 2;
  /** The reading column width, which caps how wide a two-column page gets. */
  maxWidth: number;
  /** A forward turn (key, tap, wheel, flick) was asked of the last page: the reader shows the next-story card. */
  onPastEnd?: () => void;
  /** Extra deps that should re-trigger page measurement (e.g. content changes) */
  measureDeps: unknown[];
}

const EMPTY_NAV: PageNavState = { canPrev: false, canNext: false, currentPage: 0, totalPages: 0, columnTotal: 0 };

export function useArticlePagination({
  entryId,
  isPaginated,
  einkMode,
  scrollRef,
  columnCount,
  onPastEnd,
  measureDeps,
}: UseArticlePaginationOptions) {
  const onPastEndRef = useRef(onPastEnd);
  useLayoutEffect(() => { onPastEndRef.current = onPastEnd; });
  // ─── Page width measurement ────────────────────────────────────
  const [pageWidth, setPageWidth] = useState(0);
  // The room the layout has before its gutters. Columns resolve from this, not from pageWidth, which the choice itself sets.
  const [roomWidth, setRoomWidth] = useState(0);
  const [trailingBlankColumns, setTrailingBlankColumns] = useState(0);
  const [targetScrollWidth, setTargetScrollWidth] = useState(0);

  // ─── Synchronous initial measurement before first paint ───────
  // Using useLayoutEffect for the initial measure means the column count is
  // correct on the very first render, avoiding the single-column flash that
  // happens when pageWidth starts at 0.
  useLayoutEffect(() => {
    if (!isPaginated) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- measures the DOM before paint and resets or sets the measured sizes; no external value to derive them from
      setPageWidth(0);
      setRoomWidth(0);
      return;
    }
    const scroller = scrollRef.current;
    if (!scroller) return;
    setRoomWidth(Math.max(0, scroller.clientWidth - ARTICLE_MIN_GUTTER_PX * 2));
    const layout = scroller.querySelector('[data-article-layout]') as HTMLElement | null;
    if (!layout) return;
    const styles = window.getComputedStyle(layout);
    const paddingX = Number.parseFloat(styles.paddingLeft || '0') + Number.parseFloat(styles.paddingRight || '0');
    const width = Math.max(0, layout.clientWidth - paddingX);
    if (width > 0) setPageWidth(width);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- measures the layout again when the entry, mode or the caller's measureDeps change; the other values are read through refs
  }, [entryId, isPaginated, scrollRef, ...measureDeps]);

  // ─── Ongoing resize observer ───────────────────────────────────
  // `frameMoving` is a dependency so that the observer is set up again when the frame stops: a new observer reports its element
  // once on observe, which is the single measure after the ease.
  const frameMoving = useFrameMoving();
  useEffect(() => {
    if (!isPaginated) return;

    const scroller = scrollRef.current;
    if (!scroller) return;

    const measure = () => {
      // Don't resize-remeasure the page width during a page turn — it can
      // cause a mid-transition column reflow / blink.
      if (isPaginatedTransitioningRef.current) return;
      // The frame is easing: wait for it to settle rather than re-flow on every frame.
      if (isFrameMoving()) return;
      setRoomWidth(Math.max(0, scroller.clientWidth - ARTICLE_MIN_GUTTER_PX * 2));
      const layout = scroller.querySelector('[data-article-layout]') as HTMLElement | null;
      if (!layout) return;

      const styles = window.getComputedStyle(layout);
      const paddingX = Number.parseFloat(styles.paddingLeft || '0') + Number.parseFloat(styles.paddingRight || '0');
      const width = Math.max(0, layout.clientWidth - paddingX);
      if (width > 0) {
        setPageWidth(width);
      }
    };

    const ro = new ResizeObserver(() => requestAnimationFrame(measure));
    ro.observe(scroller);

    const layout = scroller.querySelector('[data-article-layout]') as HTMLElement | null;
    if (layout) ro.observe(layout);

    return () => ro.disconnect();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- measureDeps is the caller's list of what changes the layout
  }, [entryId, isPaginated, scrollRef, frameMoving, ...measureDeps]);

  // ─── Derived layout ────────────────────────────────────────────
  const getPageStep = useCallback((scroller: HTMLElement) => {
    const effectivePageWidth = pageWidth > 0 ? pageWidth : scroller.clientWidth;
    return effectivePageWidth + ARTICLE_PAGE_GAP_PX;
  }, [pageWidth]);

  // Columns resolve from the room (the scroller less its gutters), which the choice never changes, so Auto cannot feed back.
  const canUseTwoColumnLayout = resolveColumns(2, roomWidth, ARTICLE_PAGE_GAP_PX) === 2;
  const effectiveColumnCount: 1 | 2 = isPaginated ? resolveColumns(columnCount, roomWidth, ARTICLE_PAGE_GAP_PX) : 1;

  const setReaderFlow = useReaderFlowStore((s) => s.setFlow);
  useEffect(() => {
    setReaderFlow({ paginated: isPaginated, resolvedColumns: effectiveColumnCount, canUseTwoColumns: canUseTwoColumnLayout, roomWidth });
  }, [isPaginated, effectiveColumnCount, canUseTwoColumnLayout, roomWidth, setReaderFlow]);
  useEffect(() => () => setReaderFlow({ paginated: false, resolvedColumns: 1, canUseTwoColumns: false, roomWidth: 0 }), [setReaderFlow]);

  const getPageMetrics = useCallback((scroller: HTMLElement) => {
    const step = getPageStep(scroller);
    const flow = scroller.querySelector('[data-article-flow]') as HTMLElement | null;
    
    // Calculate effective column stride
    const flowStyle = flow ? window.getComputedStyle(flow) : null;
    const columnGap = flowStyle ? Number.parseFloat(flowStyle.columnGap || `${ARTICLE_PAGE_GAP_PX}`) : ARTICLE_PAGE_GAP_PX;
    const fallbackColumnWidth = pageWidth > 0
      ? effectiveColumnCount === 2
        ? (pageWidth - ARTICLE_PAGE_GAP_PX) / 2
        : pageWidth
      : 0;
    // Rendered columns stretch to fill the flow, so their true stride is the geometric
    // width derived from the measured page width — NOT the specified `column-width`, which
    // carries the two-column fit epsilon and would under-measure the stride (inflating the
    // column count by the odd blank page on long articles). Prefer the geometric value once
    // the page width is known; fall back to the computed value only before first measure.
    const measuredColumnWidth = flowStyle ? Number.parseFloat(flowStyle.columnWidth || '0') : 0;
    const columnWidth = fallbackColumnWidth > 0
      ? fallbackColumnWidth
      : (Number.isFinite(measuredColumnWidth) && measuredColumnWidth > 0 ? measuredColumnWidth : 0);
    const columnStride = columnWidth > 0 ? columnWidth + columnGap : step;
    
    const renderedTrailingBlankColumns = flow?.querySelectorAll('[data-article-trailing-spacer]').length ?? 0;
    
    // WebKit often truncates scrollWidth for short columns. We append &nbsp; blocks to
    // force accurate widths, making naturalFlowScrollWidth a perfect multiple of columns.
    const currentScrollWidth = flow ? flow.scrollWidth : 0;
    const naturalFlowScrollWidth = Math.max(0, currentScrollWidth - renderedTrailingBlankColumns * columnStride);
    
    const naturalColumnCount = columnStride > 0
      ? Math.max(1, Math.round((naturalFlowScrollWidth + columnGap) / columnStride))
      : 1;

    const nextTrailingBlankColumns = effectiveColumnCount > 1
      ? (effectiveColumnCount - (naturalColumnCount % effectiveColumnCount || effectiveColumnCount)) % effectiveColumnCount
      : 0;

    const totalPages = Math.max(1, Math.ceil((naturalColumnCount + nextTrailingBlankColumns) / effectiveColumnCount));

    const nextTargetScrollWidth = Math.round((totalPages - 1) * step) + scroller.clientWidth;

    const getPageLeft = (pageIndex: number) => {
      const clampedPage = Math.max(0, Math.min(totalPages - 1, pageIndex));
      return Math.round(clampedPage * step);
    };

    return {
      step,
      totalPages,
      columnTotal: naturalColumnCount,
      getPageLeft,
      lastPageLeft: Math.round((totalPages - 1) * step),
      trailingBlankColumns: nextTrailingBlankColumns,
      targetScrollWidth: nextTargetScrollWidth,
    };
  }, [effectiveColumnCount, getPageStep, pageWidth]);

  const syncTrailingSpace = useCallback((nextBlankColumns: number, nextWidth: number) => {
    setTrailingBlankColumns((prev) => prev === nextBlankColumns ? prev : nextBlankColumns);
    setTargetScrollWidth((prev) => prev === nextWidth ? prev : nextWidth);
  }, []);

  // ─── Navigation state ─────────────────────────────────────────
  const [pageNavState, setPageNavState] = useState<PageNavState>(EMPTY_NAV);

  // One tick per h2/h3, placed on the track like the fill is (page / (totalPages - 1)).
  const [sections, setSections] = useState<SectionTick[]>([]);
  const measureSections = useCallback((scroller: HTMLElement, step: number, totalPages: number): SectionTick[] => {
    const flow = scroller.querySelector('[data-article-flow]') as HTMLElement | null;
    if (!flow) return [];
    const origin = flow.getBoundingClientRect().left;
    const headings = Array.from(flow.querySelectorAll<HTMLElement>('h2, h3')).map((h) => ({
      title: h.textContent ?? '',
      left: h.getBoundingClientRect().left - origin,
    }));
    return sectionTicks(headings, step, totalPages);
  }, []);

  const updatePageNavState = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;

    const {
      step,
      totalPages,
      columnTotal,
      lastPageLeft,
      trailingBlankColumns: nextBlankColumns,
      targetScrollWidth: nextWidth
    } = getPageMetrics(scroller);
    syncTrailingSpace(nextBlankColumns, nextWidth);
    const nextSections = measureSections(scroller, step, totalPages);
    setSections((prev) => (
      prev.length === nextSections.length
      && prev.every((t, i) => t.page === nextSections[i].page && t.title === nextSections[i].title && t.fraction === nextSections[i].fraction)
    ) ? prev : nextSections);
    const currentPage = totalPages <= 1
      ? 0
      : scroller.scrollLeft >= lastPageLeft - 4
        ? totalPages - 1
        : Math.round(scroller.scrollLeft / step);
    const next: PageNavState = {
      canPrev: currentPage > 0,
      canNext: currentPage < totalPages - 1,
      currentPage,
      totalPages,
      columnTotal,
    };
    setPageNavState((prev) => (
      prev.canPrev === next.canPrev
      && prev.canNext === next.canNext
      && prev.currentPage === next.currentPage
      && prev.totalPages === next.totalPages
      && prev.columnTotal === next.columnTotal
    ) ? prev : next);
  }, [getPageMetrics, measureSections, scrollRef, syncTrailingSpace]);

  // Kick off initial nav-state computation + resize listener
  useEffect(() => {
    if (!isPaginated) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- measures the DOM before paint and resets or sets the measured sizes; no external value to derive them from
      setPageNavState(EMPTY_NAV);
      return;
    }
    const scroller = scrollRef.current;
    if (!scroller) {
      setPageNavState(EMPTY_NAV);
      return;
    }

    const update = () => updatePageNavState();
    const scheduleUpdate = () => requestAnimationFrame(() => requestAnimationFrame(update));

    scheduleUpdate();
    const timerIds = [
      window.setTimeout(update, 50),
      window.setTimeout(update, 200),
      window.setTimeout(update, 500),
    ];
    window.addEventListener('resize', scheduleUpdate);
    return () => {
      timerIds.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('resize', scheduleUpdate);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the update handler is reset only when the entry, mode, page width or measureDeps change
  }, [entryId, isPaginated, pageWidth, scrollRef, updatePageNavState, ...measureDeps]);

  // ─── Trailing-space re-snap (useLayoutEffect) ────────────────────────────
  // syncTrailingSpace queues a React state update → React commits → CSS var
  // --article-page-trailing-px-spacer changes → browser reflows column layout.
  // If scrollLeft is left uncorrected, the user briefly sees the wrong page
  // (flash + progress bar jump) before any async snap can fix it.
  // useLayoutEffect runs synchronously after React's DOM mutation, before the
  // browser paints, so we can re-snap scrollLeft with zero visible flash.
  useLayoutEffect(() => {
    if (!isPaginated || isPaginatedTransitioningRef.current) return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    const { step, totalPages, getPageLeft } = getPageMetrics(scroller);
    const currentPage = Math.max(0, Math.min(totalPages - 1, Math.round(scroller.scrollLeft / step)));
    const snapLeft = getPageLeft(currentPage);
    if (Math.abs(snapLeft - scroller.scrollLeft) > 2) {
      scroller.scrollLeft = snapLeft;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-snaps only when the trailing space or the scroll width changes; the rest is read at that moment
  }, [trailingBlankColumns, targetScrollWidth]);

  // ─── Image-load nav-state refresh ────────────────────────────────────────
  // Inline images load asynchronously and expand scrollWidth, shifting the
  // page count. We call updatePageNavState (which includes syncTrailingSpace)
  // after each image loads so the page count and trailing space stay correct.
  // The trailing-space useLayoutEffect above handles the scroll re-snap after
  // the state commits, so we do NOT manually set scrollLeft here.
  //
  // Deps intentionally exclude pageWidth / trailing-space state so this effect
  // only re-attaches when the article content changes, not on every page turn.
  const imageLoadUpdateNavRef = useRef(updatePageNavState);
  useLayoutEffect(() => { imageLoadUpdateNavRef.current = updatePageNavState; });

  useEffect(() => {
    if (!isPaginated) return;
    const scroller = scrollRef.current;
    if (!scroller) return;

    const onImageLoad = () => {
      if (isPaginatedTransitioningRef.current) return;
      // Two rAFs: let the browser reflow columns around the newly-sized image.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (isPaginatedTransitioningRef.current) return;
        imageLoadUpdateNavRef.current();
        // scrollLeft correction is handled by the trailing-space useLayoutEffect.
      }));
    };

    // Attach to all images that haven't finished loading yet.
    const imgs = Array.from(scroller.querySelectorAll<HTMLImageElement>('img'));
    const unloaded = imgs.filter((img) => !img.complete);
    unloaded.forEach((img) => img.addEventListener('load', onImageLoad, { once: true }));

    // Also watch for images injected later (e.g. lazy-loaded or reader-view switch).
    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node instanceof HTMLImageElement && !node.complete) {
            node.addEventListener('load', onImageLoad, { once: true });
          } else if (node instanceof Element) {
            node.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
              if (!img.complete) img.addEventListener('load', onImageLoad, { once: true });
            });
          }
        }
      }
    });
    mo.observe(scroller, { childList: true, subtree: true });

    return () => {
      unloaded.forEach((img) => img.removeEventListener('load', onImageLoad));
      mo.disconnect();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the observer is rebuilt only when the entry, mode or measureDeps change
  }, [entryId, isPaginated, scrollRef, ...measureDeps]);

  // ─── Snap correction ──────────────────────────────────────────
  const isPaginatedTransitioningRef = useRef(false);

  useEffect(() => {
    if (!isPaginated || pageWidth <= 0) return;
    if (isPaginatedTransitioningRef.current) return;

    const scroller = scrollRef.current;
    if (!scroller) return;

    const {
      step,
      totalPages,
      getPageLeft,
      trailingBlankColumns: nextBlankColumns,
      targetScrollWidth: nextWidth
    } = getPageMetrics(scroller);
    syncTrailingSpace(nextBlankColumns, nextWidth);
    const currentPage = Math.max(0, Math.min(totalPages - 1, Math.round(scroller.scrollLeft / step)));
    const snapLeft = getPageLeft(currentPage);

    if (Math.abs(snapLeft - scroller.scrollLeft) > 2) {
      scroller.scrollLeft = snapLeft;
    }

    requestAnimationFrame(updatePageNavState);
  }, [entryId, getPageMetrics, isPaginated, pageWidth, scrollRef, syncTrailingSpace, updatePageNavState]);

  // ─── Page turn animation & lifecycle ──────────────────────────
  const pageTurnAnimationFrameRef = useRef<number | null>(null);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (pageTurnAnimationFrameRef.current !== null) cancelAnimationFrame(pageTurnAnimationFrameRef.current);
      isPaginatedTransitioningRef.current = false;
    };
  }, []);

  const animatePaginatedScrollTo = useCallback((scroller: HTMLElement, targetLeft: number, onComplete: () => void) => {
    if (pageTurnAnimationFrameRef.current !== null) {
      cancelAnimationFrame(pageTurnAnimationFrameRef.current);
      pageTurnAnimationFrameRef.current = null;
    }

    const startLeft = scroller.scrollLeft;
    const distance = targetLeft - startLeft;
    if (Math.abs(distance) < 2) {
      scroller.scrollLeft = targetLeft;
      onComplete();
      return;
    }

    const startTime = performance.now();
    const step = (now: number) => {
      const progress = Math.min((now - startTime) / PAGINATION_SCROLL_ANIMATION_MS, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      scroller.scrollLeft = startLeft + distance * eased;

      if (progress < 1) {
        pageTurnAnimationFrameRef.current = requestAnimationFrame(step);
        return;
      }
      scroller.scrollLeft = targetLeft;
      pageTurnAnimationFrameRef.current = null;
      onComplete();
    };
    pageTurnAnimationFrameRef.current = requestAnimationFrame(step);
  }, []);

  /**
   * Animate the scroller to an exact offset (at once on e-ink). Shared by discrete page turns and the release of a
   * follow-the-finger drag, which both just need to land on a page boundary.
   */
  const settleToScrollLeft = useCallback((scroller: HTMLElement, targetLeft: number) => {
    if (Math.abs(targetLeft - scroller.scrollLeft) < 2) {
      scroller.scrollLeft = targetLeft;
      requestAnimationFrame(updatePageNavState);
      return;
    }

    if (pageTurnAnimationFrameRef.current !== null) {
      cancelAnimationFrame(pageTurnAnimationFrameRef.current);
      pageTurnAnimationFrameRef.current = null;
    }
    // eslint-disable-next-line react-hooks/immutability -- the ref is set inside the page-turn callback that runs from events, not during render; the effect that reads it only sees it later
    isPaginatedTransitioningRef.current = true;

    const finalizeTurn = () => {
      isPaginatedTransitioningRef.current = false;
      requestAnimationFrame(updatePageNavState);
      window.setTimeout(updatePageNavState, einkMode ? 60 : PAGINATION_SCROLL_ANIMATION_MS + 32);
    };

    if (einkMode) {
      scroller.scrollLeft = targetLeft;
      requestAnimationFrame(finalizeTurn);
      return;
    }
    animatePaginatedScrollTo(scroller, targetLeft, finalizeTurn);
  }, [animatePaginatedScrollTo, einkMode, updatePageNavState]);

  const scrollByPage = useCallback((direction: 1 | -1) => {
    const scroller = scrollRef.current;
    if (!scroller || isPaginatedTransitioningRef.current) return;

    const {
      step,
      totalPages,
      getPageLeft,
      trailingBlankColumns: nextBlankColumns,
      targetScrollWidth: nextWidth
    } = getPageMetrics(scroller);
    syncTrailingSpace(nextBlankColumns, nextWidth);
    const currentPage = Math.max(0, Math.min(totalPages - 1, Math.round(scroller.scrollLeft / step)));
    if (direction === 1 && currentPage >= totalPages - 1) {
      onPastEndRef.current?.();
      return;
    }
    const targetPage = Math.max(0, Math.min(totalPages - 1, currentPage + direction));
    settleToScrollLeft(scroller, getPageLeft(targetPage));
  }, [getPageMetrics, scrollRef, settleToScrollLeft, syncTrailingSpace]);

  /** Jump to a page (a footer tick); the same settle as a turn, so e-ink and the animation are reused. */
  const goToPage = useCallback((pageIndex: number) => {
    const scroller = scrollRef.current;
    if (!scroller || isPaginatedTransitioningRef.current) return;
    settleToScrollLeft(scroller, getPageMetrics(scroller).getPageLeft(pageIndex));
  }, [getPageMetrics, scrollRef, settleToScrollLeft]);

  // ─── Follow-the-finger drag ───────────────────────────────────
  // Pagination is driven by scrollLeft, so a drag can move the real content
  // under the pointer 1:1 and release onto the nearest page boundary. Nothing
  // commits mid-gesture.
  const dragRef = useRef<{
    startLeft: number;
    step: number;
    totalPages: number;
    maxLeft: number;
    getPageLeft: (pageIndex: number) => number;
  } | null>(null);

  /**
   * Take over the scroller for a live drag. Returns false when dragging is not
   * available — on E-ink, which cannot repaint fast enough to track a pointer,
   * and on single-page articles — so callers can fall back to a discrete turn.
   */
  const beginPageDrag = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller || einkMode || isPaginatedTransitioningRef.current) return false;

    const {
      step,
      totalPages,
      getPageLeft,
      lastPageLeft,
      trailingBlankColumns: nextBlankColumns,
      targetScrollWidth: nextWidth
    } = getPageMetrics(scroller);
    syncTrailingSpace(nextBlankColumns, nextWidth);
    if (totalPages <= 1 || step <= 0) return false;

    // Start from where the page actually is, not where an in-flight animation
    // was heading, so grabbing a moving page does not jump.
    if (pageTurnAnimationFrameRef.current !== null) {
      cancelAnimationFrame(pageTurnAnimationFrameRef.current);
      pageTurnAnimationFrameRef.current = null;
    }

    dragRef.current = {
      startLeft: scroller.scrollLeft,
      step,
      totalPages,
      maxLeft: lastPageLeft,
      getPageLeft,
    };
    return true;
  }, [einkMode, getPageMetrics, scrollRef, syncTrailingSpace]);

  /** Track the pointer. `dx` is the gesture's total horizontal travel. */
  const movePageDrag = useCallback((dx: number) => {
    const scroller = scrollRef.current;
    const drag = dragRef.current;
    if (!scroller || !drag) return;
    // Dragging left (negative dx) pulls the next page in from the right.
    scroller.scrollLeft = Math.max(0, Math.min(drag.maxLeft, drag.startLeft - dx));
  }, [scrollRef]);

  /** Release the drag and settle onto a page. */
  const endPageDrag = useCallback((dx: number, durationMs: number) => {
    const scroller = scrollRef.current;
    const drag = dragRef.current;
    dragRef.current = null;
    if (!scroller || !drag) return;

    // A flick advances one page from where the drag started, however far it got.
    // Otherwise the page the content is now nearest wins, so dragging past
    // halfway turns and anything short of that falls back.
    const startPage = Math.round(drag.startLeft / drag.step);
    const targetPage = isSwipeFlick(dx, durationMs)
      ? startPage + (dx < 0 ? 1 : -1)
      : Math.round(scroller.scrollLeft / drag.step);

    // A flick forward from the last page asks for what comes after it.
    if (targetPage > drag.totalPages - 1 && dx < 0) onPastEndRef.current?.();
    const clampedPage = Math.max(0, Math.min(drag.totalPages - 1, targetPage));
    settleToScrollLeft(scroller, Math.min(drag.getPageLeft(clampedPage), drag.maxLeft));
  }, [scrollRef, settleToScrollLeft]);

  /** Abandon a drag (touch cancelled) and return to the page it started on. */
  const cancelPageDrag = useCallback(() => {
    const scroller = scrollRef.current;
    const drag = dragRef.current;
    dragRef.current = null;
    if (!scroller || !drag) return;
    const startPage = Math.max(0, Math.min(drag.totalPages - 1, Math.round(drag.startLeft / drag.step)));
    settleToScrollLeft(scroller, Math.min(drag.getPageLeft(startPage), drag.maxLeft));
  }, [scrollRef, settleToScrollLeft]);

  const handlePrevPage = useCallback(() => scrollByPage(-1), [scrollByPage]);
  const handleNextPage = useCallback(() => scrollByPage(1), [scrollByPage]);

  // ─── Paginated article style ──────────────────────────────────
  const paginatedArticleStyle: CSSProperties | undefined = isPaginated
    ? {
        '--article-page-width': pageWidth > 0 ? `${pageWidth}px` : 'calc(100vw - 3rem)',
        '--article-page-height': '100%',
        '--article-scroll-width': targetScrollWidth > 0 ? `${targetScrollWidth}px` : '100%',
         
        scrollBehavior: 'auto',
        touchAction: 'none',
      } as CSSProperties
    : undefined;

  return {
    pageWidth,
    pageNavState,
    canUseTwoColumnLayout,
    effectiveColumnCount,
    handlePrevPage,
    handleNextPage,
    goToPage,
    sections,
    beginPageDrag,
    movePageDrag,
    endPageDrag,
    cancelPageDrag,
    paginatedArticleStyle,
    trailingBlankColumns,
  };
}
