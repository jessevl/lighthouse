/**
 * @file useRowReorder.ts
 * @description Pick a row up and put it down, for Up next and the shows. Pointer events (so a mouse, a pen and a finger on a grip all work, and e-ink behaves the same): the drag starts after 4 px, the row lifts and follows the pointer (a transform, so nothing reflows), the list scrolls when the pointer nears its edge, a line marks where the row will land, Esc cancels. The grip, or the row itself, is a keyboard handle too: Alt+Up and Alt+Down (or plain Up and Down on a grip) move the row one step. Touch on a whole row keeps scrolling; only a grip drags by touch.
 * Used by: UpNext, ListenPane, ManageShows.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

const THRESHOLD_PX = 4;
const EDGE_PX = 64;
const MAX_SCROLL_PX = 18;

/** Pixels per frame to scroll when the pointer is `y` inside a box from `top` to `bottom`: toward the nearer edge, faster the closer, 0 in the middle. */
export function edgeSpeed(y: number, top: number, bottom: number, edge = EDGE_PX, max = MAX_SCROLL_PX): number {
  if (y < top + edge) return -Math.round(max * Math.min(1, (top + edge - y) / edge));
  if (y > bottom - edge) return Math.round(max * Math.min(1, (y - (bottom - edge)) / edge));
  return 0;
}

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let node = el?.parentElement ?? null; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}

export interface ReorderState {
  /** The row being carried. */
  carried: string | null;
  /** The index (among the rows that are not carried) the row would land at. */
  at: number | null;
}

/** The order after moving `id` to `index` among the others. */
export function moveTo(ids: string[], id: string, index: number): string[] {
  const rest = ids.filter((x) => x !== id);
  rest.splice(Math.max(0, Math.min(rest.length, index)), 0, id);
  return rest;
}

/** Which gap a pointer at `y` is in, given the middles of the rows that are not carried. */
export function gapAt(middles: number[], y: number): number {
  let n = 0;
  while (n < middles.length && y > middles[n]) n += 1;
  return n;
}

export function useRowReorder(ids: string[], onChange: (next: string[]) => void) {
  const containerRef = useRef<HTMLElement | null>(null);
  const [state, setState] = useState<ReorderState>({ carried: null, at: null });
  const idsRef = useRef(ids);
  const changeRef = useRef(onChange);
  useLayoutEffect(() => {
    idsRef.current = ids;
    changeRef.current = onChange;
  });
  const dragged = useRef(false);
  const cancel = useRef<(() => void) | null>(null);

  useEffect(() => () => cancel.current?.(), []);

  const middles = useCallback((skip: string): number[] => {
    const rows = containerRef.current?.querySelectorAll<HTMLElement>('[data-reorder-id]');
    return Array.from(rows ?? [])
      .filter((el) => el.dataset.reorderId !== skip)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      });
  }, []);

  const begin = useCallback(
    (id: string, event: ReactPointerEvent, handle: 'grip' | 'row') => {
      if (event.button !== 0) return;
      if (handle === 'row' && event.pointerType === 'touch') return;
      const startY = event.clientY;
      const rowEl = containerRef.current?.querySelector<HTMLElement>(`[data-reorder-id="${CSS.escape(id)}"]`) ?? null;
      const scroller = scrollParent(rowEl);
      const startScroll = scroller?.scrollTop ?? 0;
      let lastY = startY;
      let active = false;
      let at: number | null = null;
      let raf = 0;
      let offset = 0;
      const place = () => {
        at = gapAt(middles(id), lastY);
        offset = lastY - startY + ((scroller?.scrollTop ?? 0) - startScroll);
        if (rowEl) rowEl.style.transform = `translate3d(0, ${offset}px, 0)`;
        setState((prev) => (prev.carried === id && prev.at === at ? prev : { carried: id, at }));
      };
      const tick = () => {
        if (!active || !scroller) return;
        const box = scroller.getBoundingClientRect();
        const speed = edgeSpeed(lastY, Math.max(0, box.top), Math.min(window.innerHeight, box.bottom));
        if (speed !== 0) {
          scroller.scrollTop += speed;
          place();
        }
        raf = requestAnimationFrame(tick);
      };
      const onMove = (e: PointerEvent) => {
        lastY = e.clientY;
        if (!active && Math.abs(e.clientY - startY) < THRESHOLD_PX) return;
        if (!active) {
          active = true;
          dragged.current = true;
          document.body.style.userSelect = 'none';
          if (rowEl) {
            rowEl.style.transition = 'none';
            rowEl.dataset.lifted = '';
          }
          raf = requestAnimationFrame(tick);
        }
        place();
      };
      const settle = (commit: boolean) => {
        if (!rowEl) return;
        const before = rowEl.getBoundingClientRect().top - offset;
        const done = () => {
          delete rowEl.dataset.lifted;
          rowEl.style.transition = '';
          rowEl.style.transform = '';
        };
        const next = commit && at !== null ? moveTo(idsRef.current, id, at) : null;
        if (next && next.join() !== idsRef.current.join()) changeRef.current(next);
        // After the list re-renders the row sits in its new place; start from where the finger left it and let the spring carry it the rest.
        requestAnimationFrame(() => {
          const row = containerRef.current?.querySelector<HTMLElement>(`[data-reorder-id="${CSS.escape(id)}"]`) ?? rowEl;
          const shift = row.getBoundingClientRect().top - offset - before;
          row.style.transition = 'none';
          row.style.transform = `translate3d(0, ${offset - shift}px, 0)`;
          void row.offsetHeight;
          row.style.transition = '';
          row.style.transform = '';
          window.setTimeout(() => {
            delete row.dataset.lifted;
            done();
          }, 400);
        });
      };
      const finish = (commit: boolean) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('keydown', onKey, true);
        cancelAnimationFrame(raf);
        cancel.current = null;
        document.body.style.userSelect = '';
        setState({ carried: null, at: null });
        if (active) {
          settle(commit);
          // The click that follows the drop must not open the row.
          window.setTimeout(() => {
            dragged.current = false;
          }, 0);
        }
      };
      const onUp = () => finish(true);
      const onCancel = () => finish(false);
      const onKey = (e: globalThis.KeyboardEvent) => {
        if (e.key === 'Escape' && active) {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        }
      };
      cancel.current = () => finish(false);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('keydown', onKey, true);
    },
    [middles],
  );

  const step = useCallback((id: string, delta: -1 | 1): boolean => {
    const list = idsRef.current;
    const from = list.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= list.length) return false;
    changeRef.current(moveTo(list, id, to));
    return true;
  }, []);

  /** Props for the element that holds the rows. */
  const containerProps = {
    ref: (el: HTMLElement | null) => {
      containerRef.current = el;
    },
    onClickCapture: (event: React.MouseEvent) => {
      if (dragged.current) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
  };

  /** Props for a row: its id, the carried and landing marks, and (when `handle` is 'row') the drag itself. */
  const rowProps = (id: string, index: number, handle: 'grip' | 'row' = 'grip') => {
    const carried = state.carried === id;
    // The landing line: before the row whose index among the non-carried rows equals `at`; after the last row when `at` is the end.
    let drop: 'before' | 'after' | undefined;
    if (state.carried !== null && !carried && state.at !== null) {
      const pos = ids.filter((x) => x !== state.carried).indexOf(id);
      if (pos === state.at) drop = 'before';
      else if (pos === ids.filter((x) => x !== state.carried).length - 1 && state.at === pos + 1) drop = 'after';
    }
    return {
      'data-reorder-id': id,
      'data-reorder-index': index,
      'data-carried': carried || undefined,
      'data-drop': drop,
      ...(handle === 'row'
        ? {
            onPointerDown: (e: ReactPointerEvent) => begin(id, e, 'row'),
            onKeyDown: (e: KeyboardEvent) => {
              if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                e.preventDefault();
                step(id, e.key === 'ArrowUp' ? -1 : 1);
              }
            },
          }
        : {}),
    };
  };

  /** Props for a grip button inside a row. */
  const gripProps = (id: string) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      e.preventDefault();
      begin(id, e, 'grip');
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        step(id, e.key === 'ArrowUp' ? -1 : 1);
      }
    },
    style: { touchAction: 'none' } as const,
  });

  return { state, containerProps, rowProps, gripProps, step };
}
