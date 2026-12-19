/**
 * @file useAutoHideControls.ts
 * @description Hides a reader's controls (toolbar, page buttons) after a period of inactivity. The timer resets each time the inputs change (e.g. the controls are toggled again).
 * Used by: ArticleReader, EPUBReader.
 */

import { useEffect } from 'react';
import { shouldAutoHide } from '@/lib/reader-controls';

const DEFAULT_AUTO_HIDE_MS = 4000;

export function useAutoHideControls(
  showControls: boolean,
  setShowControls: (show: boolean) => void,
  /** Extra conditions that suppress auto-hide (e.g. loading, TOC open) */
  suppressWhen?: boolean,
  delayMs = DEFAULT_AUTO_HIDE_MS,
) {
  useEffect(() => {
    // delayMs <= 0 is "Never": the controls stay until the reader hides them itself.
    if (!showControls || suppressWhen || !shouldAutoHide(delayMs)) return;
    const timer = setTimeout(() => setShowControls(false), delayMs);
    return () => clearTimeout(timer);
  }, [showControls, setShowControls, suppressWhen, delayMs]);
}
