/**
 * @file section-ticks.ts
 * @description The footer of the paged full view: where each h2/h3 of a story sits on the progress track, and what the page label says.
 * Ticks use the same mapping as the fill (page / (totalPages - 1)), so a tick and the fill meet when that section is on screen.
 * Used by: entries/useArticlePagination, reader/ReaderFooter.
 */

export interface SectionHeading {
  title: string;
  /** The heading's x within the flow (scroll-invariant), in px. */
  left: number;
}

export interface SectionTick {
  /** 0-based page (a spread when the story runs in two columns). */
  page: number;
  /** 0..1 along the track. */
  fraction: number;
  title: string;
}

export function sectionTicks(headings: SectionHeading[], pageStep: number, totalPages: number): SectionTick[] {
  if (pageStep <= 0 || totalPages <= 0) return [];
  const last = totalPages - 1;
  const ticks: SectionTick[] = [];
  for (const h of headings) {
    const title = h.title.trim();
    if (!title) continue;
    // A heading that starts a page sits on its boundary; 2px of slack keeps rounding from putting it on the page before.
    const page = Math.max(0, Math.min(last, Math.floor((h.left + 2) / pageStep)));
    ticks.push({ page, fraction: last > 0 ? page / last : 0, title });
  }
  return ticks;
}

/**
 * "Page 3 of 7" in one column; "Pages 5–6 of 12" in two, counting columns. A last spread with one column reads "Page 13 of 13".
 * `current` is 0-based; `columnTotal` counts the story's real columns (no blank filler).
 */
export function pageLabel(current: number, columnTotal: number, columns: 1 | 2): string {
  const total = Math.max(1, columnTotal);
  if (columns === 1) return `Page ${Math.min(current, total - 1) + 1} of ${total}`;
  const first = Math.min(current * 2 + 1, total);
  const second = Math.min(first + 1, total);
  return first === second ? `Page ${first} of ${total}` : `Pages ${first}–${second} of ${total}`;
}
