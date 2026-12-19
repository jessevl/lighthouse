/**
 * @file reader-controls.ts
 * @description The "Hide controls after" choices (Settings, Appearance, E-ink): seconds before a reader hides its
 * toolbars and page buttons. 0 means never. ArticleReader, EPUBReader and PDFViewer pass `seconds * 1000` to
 * useAutoHideControls, which skips its timer when `shouldAutoHide` says no.
 */

export const HIDE_CONTROLS_OPTIONS = [
  { value: 2, label: '2 s' },
  { value: 4, label: '4 s' },
  { value: 0, label: 'Never' },
] as const;

/** A delay in ms starts a hide timer only when it is positive; 0 (or less) is "never". */
export function shouldAutoHide(delayMs: number): boolean {
  return Number.isFinite(delayMs) && delayMs > 0;
}

/** The segment to light up for a stored delay: stored values outside the three choices fall back to the nearest one. */
export function hideControlsChoice(seconds: number): number {
  if (seconds <= 0) return 0;
  return seconds <= 3 ? 2 : 4;
}
