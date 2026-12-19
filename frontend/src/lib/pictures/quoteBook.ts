/**
 * @file quoteBook.ts
 * @description The colour of the highlighted line in the Quote page's open book: the hue of the highlight the page quotes, so the book shows the line as it was marked. A highlight with no colour, an unknown colour or one the book no longer lists is yellow, the highlighter's usual. Pure.
 *
 * Used by: components/edition/templates/QuotePage.
 */
import { toHue, type HueName } from '@frameer/lib/hues';

export function highlightHue(highlights: readonly { id: string; color?: string | null }[] | undefined, highlightId: string): HueName {
  const found = highlights?.find((h) => h.id === highlightId);
  return toHue(found?.color) ?? 'yellow';
}
