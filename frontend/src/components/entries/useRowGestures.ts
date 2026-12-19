/**
 * @file useRowGestures.ts
 * @description What a story row does with the pointer beyond opening the story: Ctrl/Cmd-click toggles it into the selection, Shift-click extends the range, a long-press on touch starts the selection (450 ms), and the context menu key or a right-click opens the article menu. A long-press swallows the click that follows it.
 * Used by: EntryCard.
 */
import { useCallback, useRef, type MouseEvent, type PointerEvent, useLayoutEffect } from 'react';
import { anchorFromEvent } from '@/stores/menus';
import type { Entry } from '@/types/api';

export const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE = 10;

export interface ClickModifiers {
  ctrl: boolean;
  shift: boolean;
  /** The click came from a finger or a pen. */
  touch: boolean;
}

export interface RowGestureHandlers {
  onActivate: (entry: Entry, mods: ClickModifiers) => void;
  onLongPress: (entry: Entry) => void;
  onMenu: (entry: Entry, anchor: ReturnType<typeof anchorFromEvent>) => void;
}

export function useRowGestures(entry: Entry, handlers: Partial<RowGestureHandlers> & { onSelect: (entry: Entry) => void }) {
  const state = useRef<{ timer: ReturnType<typeof setTimeout> | null; x: number; y: number; type: string; fired: boolean }>({ timer: null, x: 0, y: 0, type: 'mouse', fired: false });
  const latest = useRef({ entry, handlers });
  useLayoutEffect(() => { latest.current = { entry, handlers }; });

  const cancel = useCallback(() => {
    if (state.current.timer) clearTimeout(state.current.timer);
    state.current.timer = null;
  }, []);

  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      state.current.type = event.pointerType || 'mouse';
      state.current.fired = false;
      if (event.pointerType === 'mouse' || !latest.current.handlers.onLongPress) return;
      state.current.x = event.clientX;
      state.current.y = event.clientY;
      cancel();
      state.current.timer = setTimeout(() => {
        state.current.timer = null;
        state.current.fired = true;
        latest.current.handlers.onLongPress?.(latest.current.entry);
      }, LONG_PRESS_MS);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (!state.current.timer) return;
      if (Math.hypot(event.clientX - state.current.x, event.clientY - state.current.y) > MOVE_TOLERANCE) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onClick: (event: MouseEvent<HTMLElement>) => {
      if (state.current.fired) {
        // The long-press already acted; this click is its lift.
        state.current.fired = false;
        event.preventDefault();
        return;
      }
      const { entry: current, handlers: h } = latest.current;
      const mods: ClickModifiers = { ctrl: event.ctrlKey || event.metaKey, shift: event.shiftKey, touch: state.current.type !== 'mouse' };
      if (h.onActivate) h.onActivate(current, mods);
      else h.onSelect(current);
    },
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      event.preventDefault();
      // A touch long-press raises the browser's own context menu too; the long-press already started the selection.
      if (state.current.type !== 'mouse' && event.clientX !== 0) return;
      latest.current.handlers.onMenu?.(latest.current.entry, anchorFromEvent(event));
    },
  };
}
