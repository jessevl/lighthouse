/**
 * @file useEditionDrag.ts
 * @description Today's pages follow the gesture, like the article and EPUB readers: a touch drag or a sideways trackpad scroll moves the strip of pages (the page and its two neighbours) 1:1, and the release settles on a page with the readers' thresholds (reader/swipe-follow). At the first and last page the strip resists. Under e-ink nothing moves: a flick or a long enough sideways scroll turns at once.
 * A drag never opens the story it started on. Turning never marks anything read.
 * The strip sits in the page box's content box (the 20 px inset), so one page is the strip's width plus the gap.
 * Used by: EditionView.
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import {
  isHorizontalSwipe,
  isSwipeFlick,
  shouldCommitFollowSwipe,
  SWIPE_AXIS_LOCK_PX,
  SWIPE_FOLLOW_EDGE_DAMPING,
  SWIPE_SETTLE_MS,
} from '@/components/reader/swipe-follow';
import { usePaginationWheel } from '@/components/reader/usePaginationWheel';
import { useEditionStore } from '@/stores/edition';

/** The space between a page and its neighbour in the strip. It matches the page box's inset (20 px, 12 px on the phone), so the neighbour waits just outside the box. */
export const PAGE_GAP = 20;
export const PAGE_GAP_PHONE = 12;
export const pageGap = (phone: boolean) => (phone ? PAGE_GAP_PHONE : PAGE_GAP);

const SETTLE_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

interface EditionDragOptions {
  boxRef: RefObject<HTMLElement | null>;
  /** The strip that holds the page and its neighbours. */
  trackRef: RefObject<HTMLElement | null>;
  /** Today is shown, no story is open. */
  enabled: boolean;
  eink: boolean;
  /** The phone's gap and inset are 12 px. */
  phone: boolean;
}

const canTurn = (dir: 1 | -1) => {
  const { page, pages } = useEditionStore.getState();
  return dir > 0 ? page < pages.length - 1 : page > 0;
};

export function useEditionDrag({ boxRef, trackRef, enabled, eink, phone }: EditionDragOptions) {
  const settling = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const page = useEditionStore((s) => s.page);

  // A new page sits in the middle of the strip: put the strip back before it paints.
  useLayoutEffect(() => {
    clearTimeout(timer.current);
    settling.current = false;
    const track = trackRef.current;
    if (track) {
      track.style.transition = '';
      track.style.transform = '';
    }
    boxRef.current?.removeAttribute('data-dragging');
  }, [page, trackRef, boxRef]);

  useEffect(() => () => clearTimeout(timer.current), []);

  /** The strip at `dx` (finger travel; negative pulls the next page in), damped where there is nothing to turn to. */
  const show = (dx: number) => {
    const track = trackRef.current;
    if (!track) return;
    const travel = canTurn(dx < 0 ? 1 : -1) ? dx : dx * SWIPE_FOLLOW_EDGE_DAMPING;
    track.style.transition = 'none';
    track.style.transform = `translate3d(${travel}px, 0, 0)`;
    boxRef.current?.setAttribute('data-dragging', 'true');
  };

  /** The release: carry on to the neighbour and turn, or ease back. */
  const settle = (dx: number, durationMs: number) => {
    const track = trackRef.current;
    const box = boxRef.current;
    if (!track || !box) return;
    const dir: 1 | -1 = dx < 0 ? 1 : -1;
    const commit = canTurn(dir) && shouldCommitFollowSwipe(dx, durationMs);
    settling.current = true;
    track.style.transition = `transform ${SWIPE_SETTLE_MS}ms ${SETTLE_EASE}`;
    track.style.transform = commit ? `translate3d(${-dir * (track.clientWidth + pageGap(phone))}px, 0, 0)` : 'translate3d(0, 0, 0)';
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (commit) {
        // The strip already carried the page in: no slide on top of it. The layout effect above resets the strip.
        const store = useEditionStore.getState();
        store.goTo(store.page + dir);
        useEditionStore.setState({ turn: 0 });
        return;
      }
      settling.current = false;
      track.style.transition = '';
      track.style.transform = '';
      box.removeAttribute('data-dragging');
    }, SWIPE_SETTLE_MS);
  };

  // Touch and pen: the strip follows once the gesture is clearly sideways.
  useEffect(() => {
    const box = boxRef.current;
    if (!enabled || !box) return;
    let start: { x: number; y: number; t: number } | null = null;
    let axis: 'x' | 'y' | null = null;
    let dragged = false;

    const down = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' || settling.current) {
        start = null;
        return;
      }
      start = { x: event.clientX, y: event.clientY, t: performance.now() };
      axis = null;
      dragged = false;
    };
    const move = (event: PointerEvent) => {
      if (!start || eink) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (axis === null) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_AXIS_LOCK_PX) return;
        axis = isHorizontalSwipe(dx, dy) ? 'x' : 'y';
        if (axis === 'x') {
          dragged = true;
          box.setPointerCapture?.(event.pointerId);
        }
      }
      if (axis === 'x') show(dx);
    };
    const up = (event: PointerEvent) => {
      if (!start) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      const duration = performance.now() - start.t;
      start = null;
      if (eink) {
        // Nothing followed the finger: a clear flick turns, anything else is a tap.
        if (isHorizontalSwipe(dx, dy) && isSwipeFlick(dx, duration)) {
          dragged = true;
          useEditionStore.getState().turnBy(dx < 0 ? 1 : -1);
        }
        return;
      }
      if (axis === 'x') settle(dx, duration);
    };
    const cancel = () => {
      if (start && axis === 'x') settle(0, 0);
      start = null;
    };
    // The click that ends a drag lands on whatever was under the finger: it must not open a story.
    const click = (event: MouseEvent) => {
      if (!dragged) return;
      dragged = false;
      event.preventDefault();
      event.stopPropagation();
    };

    box.addEventListener('pointerdown', down);
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', up);
    box.addEventListener('pointercancel', cancel);
    box.addEventListener('click', click, true);
    return () => {
      box.removeEventListener('pointerdown', down);
      box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerup', up);
      box.removeEventListener('pointercancel', cancel);
      box.removeEventListener('click', click, true);
    };
    // show and settle only read refs and the store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boxRef, enabled, eink]);

  // A sideways two-finger scroll: the strip follows it and settles when it goes quiet; e-ink turns on a threshold instead.
  usePaginationWheel(
    boxRef,
    () => useEditionStore.getState().turnBy(1),
    () => useEditionStore.getState().turnBy(-1),
    enabled,
    eink ? undefined : { follow: { begin: () => !settling.current, move: show, end: settle } },
  );
}
