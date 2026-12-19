/**
 * @file selection-dock.ts
 * @description Where the selection actions of a reader go so they never cover text: a toolbar docked in the reader's own chrome (the
 * capsule's place at the top, or the foot of the page area on a phone), the Note and Look up panels on the side of the screen away from the
 * selection, and the rule for which phrases Look up takes. Pure rules for the book and the article reader alike.
 * Used by: books/EpubReaderChrome (useEpubSelection), entries/useArticleHighlights.
 */

export interface DockRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Look up takes a word or a short phrase: Wiktionary has entries for words and set phrases, not for sentences. */
export const LOOKUP_MAX_WORDS = 3;

export const wordCount = (text: string): number => text.split(/\s+/).filter(Boolean).length;

/** Null when Look up works for this selection, else the reason it does not. */
export function lookupHint(text: string): string | null {
  return wordCount(text) <= LOOKUP_MAX_WORDS ? null : `Look up takes up to ${LOOKUP_MAX_WORDS} words: select fewer`;
}

/** The word or phrase sent to the dictionary: its edges trimmed of punctuation. */
export const lookupTerm = (text: string): string => text.replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

const overlaps = (rect: DockRect, from: number, to: number, side: 'x' | 'y') => (side === 'x' ? rect.right > from && rect.left < to : rect.bottom > from && rect.top < to);

/**
 * The edge the toolbar docks at: the preferred one, unless the selection reaches into the bar's strip (then the other edge, so the
 * selection stays visible and lit).
 */
export function dockEdge(rect: DockRect, preferred: 'top' | 'bottom', viewportHeight: number, barHeight: number, margin = 8): 'top' | 'bottom' {
  const strip = preferred === 'top' ? { from: 0, to: margin + barHeight + 4 } : { from: viewportHeight - margin - barHeight - 4, to: viewportHeight };
  if (!overlaps(rect, strip.from, strip.to, 'y')) return preferred;
  return preferred === 'top' ? 'bottom' : 'top';
}

/** The side of the screen a panel of `panelWidth` docks at: away from the selection, and never over it when the other side is free. */
export function panelSide(rect: DockRect, viewportWidth: number, panelWidth: number): 'left' | 'right' {
  const centre = (rect.left + rect.right) / 2;
  const away: 'left' | 'right' = centre < viewportWidth / 2 ? 'right' : 'left';
  const covers = (side: 'left' | 'right') => (side === 'left' ? overlaps(rect, 0, panelWidth, 'x') : overlaps(rect, viewportWidth - panelWidth, viewportWidth, 'x'));
  if (!covers(away)) return away;
  const other = away === 'left' ? 'right' : 'left';
  return covers(other) ? away : other;
}
