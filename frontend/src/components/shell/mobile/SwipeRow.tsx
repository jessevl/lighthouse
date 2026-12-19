/**
 * @file SwipeRow.tsx
 * @description A list row you can swipe. Right past half the row, or a quick fling, marks the story read: a green reveal with a tick and "Read" while the row follows the finger up to 110px, then commits. Left reveals one 72px action, Later (Remove when kept); a tap elsewhere, a swipe back or a tap on the row closes them.
 * The touch is only taken once it is clearly sideways (swipe.ts), so vertical scrolling and the list's pull to refresh keep their touches. Long-press selection belongs to the row itself. Under reduced motion and e-ink the row does not follow the finger and nothing animates; the swipe still works on release.
 * Used by: StoryList (phone only).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { toggleReadLater, useIsReadLater } from '@/lib/read-later';
import { useEntriesStore } from '@/stores/entries';
import { useSettingsStore } from '@/stores/settings';
import type { Entry } from '@/types/api';
import { ACTION_PX, READ_FOLLOW_PX, decideSwipe, followOffset, lockAxis, type SwipeAxis } from './swipe';
import './phone.css';

/** One action is revealed, so the row rests 72px left (swipe.ts still follows a little past it). */
const REVEAL_PX = ACTION_PX;

interface SwipeRowProps {
  entry: Entry;
  children: ReactNode;
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function SwipeRow({ entry, children }: SwipeRowProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const einkMode = useSettingsStore((s) => s.einkMode);
  const later = useIsReadLater(entry.id);
  const unread = entry.status === 'unread';

  // The native handlers read the latest props through a ref so they attach once.
  const live = useRef({ entry, open, unread, follow: true });
  useLayoutEffect(() => {
    live.current = { entry, open, unread, follow: !einkMode && !reducedMotion() };
  });

  const close = useCallback(() => {
    setOpen(false);
    setOffset(0);
  }, []);

  // An open row closes when a touch lands anywhere else.
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('touchstart', away, { passive: true });
    return () => document.removeEventListener('touchstart', away);
  }, [open, close]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastT = 0;
    let velocity = 0;
    let axis: SwipeAxis = null;
    let tracking = false;
    let base = 0;
    let swipedAt = -1e9;

    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        tracking = false;
        return;
      }
      const t = event.touches[0];
      startX = lastX = t.clientX;
      startY = t.clientY;
      lastT = event.timeStamp;
      velocity = 0;
      axis = null;
      tracking = true;
      base = live.current.open ? -REVEAL_PX : 0;
    };

    const onMove = (event: TouchEvent) => {
      if (!tracking) return;
      const t = event.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      if (axis === null) axis = lockAxis(dx, dy);
      if (axis === 'v') {
        tracking = false;
        return;
      }
      if (axis !== 'h') return;
      // Taken: the page must not scroll or pull while the row is moving.
      if (event.cancelable) event.preventDefault();
      const dt = event.timeStamp - lastT;
      if (dt > 0) velocity = (t.clientX - lastX) / dt;
      lastX = t.clientX;
      lastT = event.timeStamp;
      setDragging(true);
      if (live.current.follow) setOffset(Math.max(followOffset(dx, base), -REVEAL_PX - 24));
    };

    const finish = (event: TouchEvent, cancelled: boolean) => {
      if (!tracking) return;
      tracking = false;
      setDragging(false);
      if (axis !== 'h') return;
      // The click that follows a swipe must not open the story.
      swipedAt = performance.now();
      const t = event.changedTouches[0];
      const dx = (t ? t.clientX : lastX) - startX;
      const dy = (t ? t.clientY : startY) - startY;
      if (cancelled) {
        setOffset(base);
        return;
      }
      if (live.current.open) {
        // An open row closes on a swipe back (right) and stays open on anything else.
        if (dx > 24) close();
        else setOffset(-REVEAL_PX);
        return;
      }
      const outcome = decideSwipe({ dx, dy, velocity, width: root.clientWidth || 360 });
      if (outcome === 'read') {
        const { entry: e, unread: wasUnread, follow } = live.current;
        if (follow) setOffset(READ_FOLLOW_PX);
        const store = useEntriesStore.getState();
        void (wasUnread ? store.markAsRead(e.id) : store.markAsUnread(e.id));
        window.setTimeout(() => setOffset(0), follow ? 160 : 0);
      } else if (outcome === 'reveal-left') {
        setOpen(true);
        setOffset(-REVEAL_PX);
      } else {
        setOffset(0);
      }
    };

    const onEnd = (event: TouchEvent) => finish(event, false);
    const onCancel = (event: TouchEvent) => finish(event, true);
    const onClickCapture = (event: MouseEvent) => {
      if ((event.target as HTMLElement).closest('.lh-swipe-act')) return;
      if (performance.now() - swipedAt < 400) {
        event.stopPropagation();
        event.preventDefault();
        return;
      }
      if (live.current.open) {
        event.stopPropagation();
        event.preventDefault();
        close();
      }
    };

    root.addEventListener('touchstart', onStart, { passive: true });
    root.addEventListener('touchmove', onMove, { passive: false });
    root.addEventListener('touchend', onEnd);
    root.addEventListener('touchcancel', onCancel);
    root.addEventListener('click', onClickCapture, true);
    return () => {
      root.removeEventListener('touchstart', onStart);
      root.removeEventListener('touchmove', onMove);
      root.removeEventListener('touchend', onEnd);
      root.removeEventListener('touchcancel', onCancel);
      root.removeEventListener('click', onClickCapture, true);
    };
  }, [close]);

  const reveal = offset > 0 ? 'read' : offset < 0 || open ? 'actions' : 'none';

  return (
    <div ref={rootRef} className="lh-swipe" data-reveal={reveal} data-dragging={dragging} data-open={open} data-testid="swipe-row">
      <div className="lh-swipe-bg lh-swipe-read" aria-hidden="true">
        {unread ? <LineIcon name="check" size={18} /> : <LineIcon name="circle" size={16} />}
        <span>{unread ? 'Read' : 'Unread'}</span>
      </div>
      <div className="lh-swipe-bg lh-swipe-acts">
        <button
          type="button"
          className="lh-swipe-act"
          data-act="later"
          aria-label={later ? 'Remove from Read later' : 'Read later'}
          tabIndex={open ? 0 : -1}
          onClick={() => {
            void toggleReadLater(entry);
            close();
          }}
        >
          <LineIcon name="readlater" size={18} inherit />
          <span>{later ? 'Remove' : 'Later'}</span>
        </button>
      </div>
      <div className="lh-swipe-fg" style={{ transform: offset ? `translateX(${offset}px)` : undefined }}>
        {children}
      </div>
    </div>
  );
}

/** A row that swipes on the phone and is left alone elsewhere, so the list can wrap its rows without branching. */
export function SwipeOnPhone({ phone, ...props }: SwipeRowProps & { phone: boolean }) {
  return phone ? <SwipeRow {...props} /> : <>{props.children}</>;
}
