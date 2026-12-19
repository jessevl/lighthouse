/**
 * @file book-highlights.ts
 * @description How a book highlight's stored colour becomes paint. New highlights store a hue name (the six favourites of the selection menu, or any of Drift's ten); `markColor` turns that into the theme-aware `--hue-<name>-mark` marker colour. Colours stored before the hue names (any CSS colour) pass through unchanged, so old highlights keep their look.
 * Used by: the EPUB reader (painting and the selection menu), the book side panel and the Highlights view (chips).
 */
import { hueVar, isHueName, toHue, type HueName } from '@frameer/lib/hues';

/** The six colours the selection menu offers, in Drift's HighlightMenu order. */
export const HIGHLIGHT_FAVOURITES: readonly HueName[] = ['yellow', 'green', 'blue', 'pink', 'orange', 'purple'];

export const DEFAULT_HIGHLIGHT_HUE: HueName = 'yellow';

/** The CSS colour to paint a stored highlight colour with: a marker variable for a hue name, the value itself for an older CSS colour. */
export function markColor(stored: string | null | undefined): string {
  const value = (stored ?? '').trim();
  if (!value) return hueVar(DEFAULT_HIGHLIGHT_HUE, 'mark');
  const key = value.toLowerCase();
  if (isHueName(key)) return hueVar(key, 'mark');
  return value;
}

/** The hue a stored colour stands for, for chips and the colour picker (an unreadable value reads as yellow). */
export function highlightHue(stored: string | null | undefined): HueName {
  return toHue(stored) ?? DEFAULT_HIGHLIGHT_HUE;
}
