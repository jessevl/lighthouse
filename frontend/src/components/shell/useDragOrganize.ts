/**
 * @file useDragOrganize.ts
 * @description Pick a feed or a folder up and put it down. Pointer events, not HTML5 drag and drop, so e-ink and the phone behave the same: a drag starts after 4 px of movement for a mouse or pen (touch keeps its long-press menu, except on the phone's Reorder grips), lifts a clone of the row, marks the source row as the dashed slot, and drops through moveFeeds (feeds onto a folder) or reorderCategories (folders between folders), both of which toast with Undo. A collapsed folder you hover opens after 0.6 s. Holding the pointer within 48 px of the pane's top or bottom edge scrolls it. Esc cancels.
 * Used by: panes, FeedsView, the phone Reorder sheet.
 */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { create } from 'zustand';
import { dropTargetAt, feedInsertIndex, mergeVisibleOrder, reorder } from '@/lib/drag-order';
import { orderedFolderIds, useFeedsStore } from '@/stores/feeds';
import { isArticleFeed } from '@/lib/feed-kind';
import { useToastsStore } from '@/stores/toasts';

const THRESHOLD_PX = 4;
/** The band at the pane's top and bottom edge where a drag scrolls it, and the fastest step per frame. */
const EDGE_PX = 48;
const MAX_STEP_PX = 14;
export const OPEN_AFTER_MS = 600;

export type DragPayload = { kind: 'feed'; ids: string[] } | { kind: 'folder'; id: string };

interface DragState {
  active: { kind: 'feed' | 'folder'; ids: string[] } | null;
  /** The folder block under a carried feed. */
  overFolder: string | null;
  /** Where a carried feed lands inside an open folder, counted over the feeds that are not being carried. */
  insert: { folderId: string; index: number } | null;
  /** The gap a carried folder would take, as an index among the visible folders; null when it would not move. */
  gap: number | null;
  /** The collapsed folder that is about to open. */
  opening: string | null;
}

const IDLE: DragState = { active: null, overFolder: null, insert: null, gap: null, opening: null };
export const useDragStore = create<DragState>(() => IDLE);

/** True while this feed or folder is being carried. */
export function useIsCarried(kind: 'feed' | 'folder', id: string): boolean {
  return useDragStore((s) => s.active?.kind === kind && s.active.ids.includes(id));
}

interface Options {
  /** Whether a folder block shows its feeds. */
  isOpen: (folderId: string) => boolean;
  open: (folderId: string) => void;
}

interface StartConfig {
  /** Let touch start the drag (the phone's Reorder grips); everywhere else touch keeps its long-press. */
  touch?: boolean;
  /** Lift the closest ancestor matching this (the grip lifts its whole row). */
  liftSelector?: string;
  /** Lift a stack ("Aeon and 1 more" with a count) instead of a clone of the row. */
  stackLabel?: { first: string; more: number };
}

/** The nearest ancestor that scrolls vertically (the pane's list), or null. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}

/** Pixels to scroll this frame for a pointer at `y` over a box: negative near the top, positive near the bottom, 0 elsewhere. */
export function edgeScrollStep(y: number, top: number, bottom: number): number {
  if (y < top + EDGE_PX) return -Math.round(MAX_STEP_PX * Math.min(1, (top + EDGE_PX - y) / EDGE_PX));
  if (y > bottom - EDGE_PX) return Math.round(MAX_STEP_PX * Math.min(1, (y - (bottom - EDGE_PX)) / EDGE_PX));
  return 0;
}

function hiddenFolders(): Set<string> {
  return new Set<string>();
}

function buildStack(rect: DOMRect, label: { first: string; more: number }, count: number): HTMLElement {
  const el = document.createElement('div');
  el.className = 'lh-lifted lh-lifted-stack';
  el.style.width = `${Math.min(rect.width, 280)}px`;
  const first = document.createElement('b');
  first.textContent = label.first;
  const more = document.createElement('span');
  more.textContent = `and ${label.more} more`;
  const n = document.createElement('span');
  n.className = 'lh-drag-n';
  n.textContent = String(count);
  el.append(first, more, n);
  return el;
}

function stripIdentity(root: HTMLElement) {
  for (const el of [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))]) {
    el.removeAttribute('data-testid');
    el.removeAttribute('data-feed-id');
    el.removeAttribute('data-folder-block');
    el.removeAttribute('id');
    el.removeAttribute('tabindex');
  }
}

export function useDragOrganize(options: Options) {
  const optionsRef = useRef(options);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);

  return useCallback((event: React.PointerEvent, payload: DragPayload, config: StartConfig = {}) => {
    if (event.button !== 0 || (event.pointerType === 'touch' && !config.touch)) return;
    const source = (config.liftSelector ? (event.currentTarget as HTMLElement).closest<HTMLElement>(config.liftSelector) : (event.currentTarget as HTMLElement)) ?? (event.currentTarget as HTMLElement);
    if ((event.target as HTMLElement).closest(config.touch ? '.lh-rord-btn' : '.lh-pin, .lh-chev-btn, .lh-rck, input, a, .lh-rord-btn')) return;
    const scope = source.closest<HTMLElement>('[data-testid="pane"], [data-testid="feeds-table"], [data-drag-scope]');
    if (!scope) return;
    cleanup.current?.();

    const startX = event.clientX;
    const startY = event.clientY;
    const rect = source.getBoundingClientRect();
    const feedIds = payload.kind === 'feed' ? payload.ids : [];
    let started = false;
    let clone: HTMLElement | null = null;
    let hoverId: string | null = null;
    let hoverTimer: ReturnType<typeof setTimeout> | undefined;
    let lastMove: PointerEvent | null = null;
    let raf = 0;
    const scroller = scrollParent(source);

    const stopHover = () => {
      clearTimeout(hoverTimer);
      hoverId = null;
    };

    const blocks = () =>
      Array.from(scope.querySelectorAll<HTMLElement>('[data-folder-block]')).map((el) => {
        const r = el.getBoundingClientRect();
        return { id: el.dataset.folderBlock ?? "", top: r.top, bottom: r.bottom };
      });

    const update = (e: PointerEvent) => {
      const bounds = scope.getBoundingClientRect();
      const inside = e.clientX >= bounds.left && e.clientX <= bounds.right;
      const rows = blocks();
      const target = inside ? dropTargetAt(rows, e.clientY, payload.kind === 'feed') : null;
      if (payload.kind === 'feed') {
        if (target?.kind !== 'folder') {
          stopHover();
          useDragStore.setState({ overFolder: null, insert: null, opening: null });
          return;
        }
        const id = target.id;
        if (optionsRef.current.isOpen(id)) {
          const lead = useFeedsStore.getState().feeds.find((f) => f.id === feedIds[0]);
          const titles = useFeedsStore
            .getState()
            .feeds.filter((f) => isArticleFeed(f) && f.category?.id === id && !feedIds.includes(f.id))
            .map((f) => f.title)
            .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
          stopHover();
          useDragStore.setState({ overFolder: id, insert: { folderId: id, index: feedInsertIndex(titles, lead?.title ?? '') }, opening: null });
        } else {
          if (hoverId !== id) {
            stopHover();
            hoverId = id;
            hoverTimer = setTimeout(() => {
              optionsRef.current.open(id);
              useDragStore.setState({ opening: null });
              hoverId = null;
            }, OPEN_AFTER_MS);
          }
          useDragStore.setState({ overFolder: id, insert: null, opening: id });
        }
        return;
      }
      if (target?.kind !== 'between-folders') {
        useDragStore.setState({ gap: null });
        return;
      }
      const from = rows.findIndex((r) => r.id === payload.id);
      useDragStore.setState({ gap: target.index === from || target.index === from + 1 ? null : target.index });
    };

    const place = (e: PointerEvent) => {
      if (!clone) return;
      // A stack hangs from the pointer; a row keeps the point it was grabbed at.
      const stack = clone.classList.contains('lh-lifted-stack');
      const dx = stack ? e.clientX - rect.left - 24 : e.clientX - startX;
      const dy = stack ? e.clientY - rect.top - 20 : e.clientY - startY;
      clone.style.setProperty('--dx', `${dx}px`);
      clone.style.setProperty('--dy', `${dy}px`);
    };

    // Scrolls the pane while the pointer rests near its top or bottom edge, and re-aims the drop target as the rows pass under it.
    const autoscroll = () => {
      raf = 0;
      if (!started || !scroller || !lastMove) return;
      const box = scroller.getBoundingClientRect();
      const step = edgeScrollStep(lastMove.clientY, box.top, box.bottom);
      if (step !== 0) {
        const before = scroller.scrollTop;
        scroller.scrollTop = before + step;
        if (scroller.scrollTop !== before) update(lastMove);
      }
      raf = requestAnimationFrame(autoscroll);
    };

    const begin = (e: PointerEvent) => {
      started = true;
      if (payload.kind === 'feed' && config.stackLabel) clone = buildStack(rect, config.stackLabel, feedIds.length);
      else {
        clone = source.cloneNode(true) as HTMLElement;
        stripIdentity(clone);
        clone.classList.add('lh-lifted');
        clone.style.width = `${rect.width}px`;
      }
      clone.setAttribute('aria-hidden', 'true');
      if (config.touch) clone.dataset.phone = 'true';
      clone.style.left = `${rect.left}px`;
      clone.style.top = `${rect.top}px`;
      document.body.append(clone);
      document.body.classList.add('lh-dragging');
      window.getSelection()?.removeAllRanges();
      useDragStore.setState({ ...IDLE, active: { kind: payload.kind, ids: payload.kind === 'feed' ? feedIds : [payload.id] } });
      place(e);
      raf = requestAnimationFrame(autoscroll);
    };

    const finish = () => {
      cancelAnimationFrame(raf);
      stopHover();
      clone?.remove();
      document.body.classList.remove('lh-dragging');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('keydown', onKey, true);
      useDragStore.setState(IDLE);
      cleanup.current = null;
    };

    function onMove(e: PointerEvent) {
      if (!started) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < THRESHOLD_PX) return;
        begin(e);
      }
      lastMove = e;
      place(e);
      update(e);
    }

    function onUp() {
      if (!started) return finish();
      const { overFolder, gap } = useDragStore.getState();
      const visible = blocks().map((b) => b.id);
      finish();
      // The click that ends a drag must not reach the row: it would select it, or close a floating pane.
      const swallow = (e: Event) => {
        e.stopPropagation();
        e.preventDefault();
      };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true), 120);

      if (payload.kind === 'feed') {
        if (overFolder == null) return;
        void useFeedsStore
          .getState()
          .moveFeeds(feedIds, overFolder)
          .catch(() => useToastsStore.getState().push({ message: 'Could not move the feeds', durationMs: 3000 }));
        return;
      }
      if (gap == null) return;
      const { categories, reorderCategories } = useFeedsStore.getState();
      const next = reorder(visible, visible.indexOf(payload.id), gap);
      const title = categories.find((c) => c.id === payload.id)?.title ?? 'folder';
      void reorderCategories(mergeVisibleOrder(orderedFolderIds(categories), next, hiddenFolders()), { toast: `Moved ${title}` }).catch(() => {});
    }

    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      finish();
    }

    cleanup.current = finish;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('keydown', onKey, true);
  }, []);
}
