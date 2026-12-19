/**
 * Shared hook for article reading progress bar & scroll position memory.
 * Used by ArticleReader.
 *
 * Uses direct DOM manipulation for the progress bar to avoid React re-renders
 * on every scroll event (which would cause dangerouslySetInnerHTML to re-apply
 * and images to flash).
 */

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

// In-memory cache of scroll positions per article (survives component re-mounts within session)
const scrollPositionCache = new Map<string, number>();

type ScrollAxis = 'vertical' | 'horizontal';

interface ArticleScrollProgress {
  /** Ref to attach to the scrollable container */
  scrollRef: RefObject<HTMLElement | null>;
  /** Ref to attach to the progress bar element (sets width % directly) */
  progressRef: RefObject<HTMLDivElement | null>;
}

const PROGRESS_REPORT_MS = 1000;

/**
 * `onProgress` hears the 0..1 fraction read at most once a second (and once more when the story closes), from both axes: pages are
 * the same scrollLeft / (scrollWidth - clientWidth) the footer fill uses.
 */
export function useArticleScrollProgress(
  entryId: string,
  axis: ScrollAxis = 'vertical',
  onProgress?: (fraction: number) => void,
): ArticleScrollProgress {
  const onProgressRef = useRef(onProgress);
  useLayoutEffect(() => {
    onProgressRef.current = onProgress;
  });
  const scrollRef = useRef<HTMLElement | null>(null);
  const progressRef = useRef<HTMLDivElement | null>(null);
  const cacheKey = `${entryId}:${axis}`;

  // Track scroll progress — writes directly to DOM, no React state
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // The callback of this story, kept for the flush on cleanup (the ref will already hold the next story's by then).
    const report0 = onProgressRef.current;
    let reportTimer: number | null = null;
    let pending: number | null = null;
    const report = () => {
      reportTimer = null;
      if (pending === null) return;
      const fraction = pending;
      pending = null;
      report0?.(fraction);
    };
    const onScroll = () => {
      const bar = progressRef.current;
      const scrollOffset = axis === 'horizontal' ? el.scrollLeft : el.scrollTop;
      const scrollExtent = axis === 'horizontal'
        ? el.scrollWidth - el.clientWidth
        : el.scrollHeight - el.clientHeight;
      if (scrollExtent <= 0) { if (bar) bar.style.width = '0%'; return; }
      const fraction = Math.min(scrollOffset / scrollExtent, 1);
      if (bar) bar.style.width = `${fraction * 100}%`;
      pending = fraction;
      if (reportTimer === null) reportTimer = window.setTimeout(report, PROGRESS_REPORT_MS);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    // The first reading measures the story's height, which lays the whole page out: it waits for the frame that lays out anyway.
    const first = requestAnimationFrame(onScroll);
    return () => {
      cancelAnimationFrame(first);
      el.removeEventListener('scroll', onScroll);
      if (reportTimer !== null) window.clearTimeout(reportTimer);
      report();
    };
  }, [axis, entryId]);

  // Save/restore scroll position — always reset to 0 for articles with no saved position,
  // so switching articles in dual-pane doesn't inherit the previous article's scroll offset.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const saved = scrollPositionCache.get(cacheKey) ?? 0;
    requestAnimationFrame(() => {
      if (axis === 'horizontal') {
        el.scrollLeft = saved;
        return;
      }
      el.scrollTop = saved;
    });
    return () => {
      scrollPositionCache.set(cacheKey, axis === 'horizontal' ? el.scrollLeft : el.scrollTop);
    };
  }, [axis, cacheKey, entryId]);

  return { scrollRef, progressRef };
}
