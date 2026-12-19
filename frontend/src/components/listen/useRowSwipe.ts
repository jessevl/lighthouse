/**
 * @file useRowSwipe.ts
 * @description The phone's swipe on an Up next row, built on the shell's swipe rules (shell/mobile/swipe.ts: the touch is only taken once it is clearly sideways, so scrolling keeps its touches): right past 96 px, or a quick fling, plays the episode next; left does the same distance and removes it (the caller shows Undo). While the finger moves the row follows it and a word on the row says what will happen; under reduced motion and e-ink the row stays still and the word shows. The click that ends a swipe is swallowed.
 * Used by: UpNext (QueueRow).
 */
import { useEffect, type RefObject } from 'react';
import { FLING_VELOCITY, lockAxis } from '@/components/shell/mobile/swipe';

export const COMMIT_PX = 96;

export type RowSwipe = 'next' | 'remove';

/** What a swipe of `dx` px at `velocity` px/ms does (null: nothing, the row springs back). */
export function rowSwipeOutcome(dx: number, velocity: number): RowSwipe | null {
  if (dx >= COMMIT_PX || (velocity >= FLING_VELOCITY && dx >= 40)) return 'next';
  if (-dx >= COMMIT_PX || (-velocity >= FLING_VELOCITY && -dx >= 40)) return 'remove';
  return null;
}

function still(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('theme-eink');
}

export function useRowSwipe(ref: RefObject<HTMLElement | null>, on: { next: () => void; remove: () => void }, enabled: boolean): void {
  useEffect(() => {
    const row = ref.current;
    if (!row || !enabled) return;
    let x0 = 0;
    let y0 = 0;
    let lastX = 0;
    let lastT = 0;
    let velocity = 0;
    let axis: 'h' | 'v' | null = null;
    let tracking = false;
    let swipedAt = -1e9;
    const reset = () => {
      row.style.transform = '';
      row.removeAttribute('data-swipe');
    };
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1 || (e.target as HTMLElement).closest('.lh-listen-grip, .lh-listen-actions')) {
        tracking = false;
        return;
      }
      x0 = lastX = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
      lastT = e.timeStamp;
      velocity = 0;
      axis = null;
      tracking = true;
    };
    const move = (e: TouchEvent) => {
      if (!tracking) return;
      const t = e.touches[0];
      const dx = t.clientX - x0;
      if (axis === null) axis = lockAxis(dx, t.clientY - y0);
      if (axis === 'v') {
        tracking = false;
        return;
      }
      if (axis !== 'h') return;
      if (e.cancelable) e.preventDefault();
      const dt = e.timeStamp - lastT;
      if (dt > 0) velocity = (t.clientX - lastX) / dt;
      lastX = t.clientX;
      lastT = e.timeStamp;
      const outcome = rowSwipeOutcome(dx, velocity);
      row.setAttribute('data-swipe', dx > 0 ? 'next' : 'remove');
      row.toggleAttribute('data-swipe-ready', outcome !== null);
      if (!still()) row.style.transform = `translateX(${Math.max(-140, Math.min(140, dx))}px)`;
    };
    const end = (e: TouchEvent, cancelled: boolean) => {
      if (!tracking) return;
      tracking = false;
      if (axis !== 'h') return;
      swipedAt = performance.now();
      const dx = (e.changedTouches[0]?.clientX ?? lastX) - x0;
      const outcome = cancelled ? null : rowSwipeOutcome(dx, velocity);
      reset();
      row.removeAttribute('data-swipe-ready');
      if (outcome === 'next') on.next();
      else if (outcome === 'remove') on.remove();
    };
    const onEnd = (e: TouchEvent) => end(e, false);
    const onCancel = (e: TouchEvent) => end(e, true);
    const click = (e: MouseEvent) => {
      if (performance.now() - swipedAt < 400) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    row.addEventListener('touchstart', start, { passive: true });
    row.addEventListener('touchmove', move, { passive: false });
    row.addEventListener('touchend', onEnd);
    row.addEventListener('touchcancel', onCancel);
    row.addEventListener('click', click, true);
    return () => {
      row.removeEventListener('touchstart', start);
      row.removeEventListener('touchmove', move);
      row.removeEventListener('touchend', onEnd);
      row.removeEventListener('touchcancel', onCancel);
      row.removeEventListener('click', click, true);
    };
  }, [ref, on, enabled]);
}
