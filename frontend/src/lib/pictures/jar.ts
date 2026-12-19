/**
 * @file jar.ts
 * @description What the highlight jar holds: one paper slip for each highlight, in the highlight's colour, oldest first so a new highlight is always the last slip and the others keep their place. A heavily marked book fills the jar but never overflows it: at most 60 slips are drawn. A highlight with an unknown colour is yellow, the highlighter's usual. Pure.
 *
 * Used by: components/books/BookSidePanel, components/books/CommonplaceView, components/pictures/Pictures (JarCanvas).
 */
import type { HueName } from '@frameer/lib/hues';
import { highlightHue } from '@/lib/book-highlights';

/** The most slips a jar shows. */
export const JAR_MAX = 60;

export function jarSlips(highlights: readonly { color?: string | null; created_at: string }[] | undefined): HueName[] {
  if (!highlights) return [];
  return [...highlights]
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .slice(0, JAR_MAX)
    .map((h) => highlightHue(h.color));
}

/** Whether a new slip drops in: the jar grew from a jar that was already showing (not from its first fill). */
export function jarDrops(before: number, after: number): boolean {
  return before > 0 && after > before;
}
