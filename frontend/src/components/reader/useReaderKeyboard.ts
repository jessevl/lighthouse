/**
 * useReaderKeyboard — Shared keyboard shortcuts for page-based readers
 *
 * Handles:
 * - ArrowLeft / ArrowRight → page navigation
 * - Space → next page
 * - Escape → close reader (only when `onClose` is passed; the article reader leaves Esc to the global handler)
 * - +/- / 0 → zoom controls (optional)
 */

import { useEffect, useRef, useLayoutEffect } from 'react';

export interface ReaderKeyboardCallbacks {
  nextPage: () => void;
  prevPage: () => void;
  onClose?: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
}

export function useReaderKeyboard(callbacks: ReaderKeyboardCallbacks, enabled = true) {
  // Keep callbacks in a ref so the stable listener always calls the latest version.
  // Using a ref (instead of re-registering the listener on every callbacks change)
  // ensures there is never a brief window where no keyboard listener is attached,
  // which would silently drop key presses after page turns.
  const callbacksRef = useRef(callbacks);
  useLayoutEffect(() => { callbacksRef.current = callbacks; });

  useEffect(() => {
    if (!enabled) return;

    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target;
      // Guard with instanceof Element: forwarded events from the EPUB iframe arrive
      // with target === window (not an Element), and calling window.closest() throws.
      const isTypingTarget = target instanceof Element && Boolean(
        target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'),
      );
      if (isTypingTarget) return;

      const isPrevPageKey = e.key === 'ArrowLeft'
        || e.key === 'ArrowUp'
        || e.key === 'PageUp';

      const isNextPageKey = e.key === 'ArrowRight'
        || e.key === 'ArrowDown'
        || e.key === 'PageDown'
        || e.key === ' ';

      // Handle page navigation
      if (isPrevPageKey || isNextPageKey) {
        e.preventDefault();

        if (isPrevPageKey) {
          callbacksRef.current.prevPage();
        } else {
          callbacksRef.current.nextPage();
        }
        return;
      }

      switch (e.key) {
        case 'Escape':
          callbacksRef.current.onClose?.();
          break;
        case '+':
        case '=':
          callbacksRef.current.onZoomIn?.();
          break;
        case '-':
          callbacksRef.current.onZoomOut?.();
          break;
        case '0':
          callbacksRef.current.onZoomReset?.();
          break;
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled]);  // stable: listener never re-registers unless enabled toggles; callbacks stay fresh via ref
}
