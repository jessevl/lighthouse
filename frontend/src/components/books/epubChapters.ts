/**
 * @file epubChapters.ts
 * @description The small pure rules the EPUB reader's chrome needs about chapters: which chapter is current, which are read, where the ticks on the progress line go, and which chapter a highlight belongs to. The reader's own pagination is not involved: these only read positions the reader already knows.
 * Used by: EpubReaderChrome.
 */

export interface ChapterStart {
  /** Index of the chapter's section in the book's spine, or -1 when it could not be found. */
  spineIndex: number;
  /** Where the chapter starts as a fraction of the book (0 to 1), or null before locations exist. */
  start: number | null;
  /** The chapter's first page number (as the reader counts pages), or null. */
  page: number | null;
}

const EPSILON = 1e-6;

/** The current chapter: the last one that starts at or before the reader's position; by label while no start is known. */
export function currentChapterIndex(chapters: readonly ChapterStart[], labels: readonly string[], percentage: number, currentLabel: string): number {
  const known = chapters.some((c) => c.start != null);
  if (known) {
    let found = -1;
    chapters.forEach((c, i) => {
      if (c.start != null && c.start <= percentage + EPSILON) found = i;
    });
    return found;
  }
  return currentLabel ? labels.lastIndexOf(currentLabel) : -1;
}

/** Fractions for the ticks on the progress line: one per chapter after the first, in order, without duplicates. */
export function chapterTicks(chapters: readonly ChapterStart[]): number[] {
  const ticks: number[] = [];
  for (const c of chapters) {
    if (c.start == null || c.start <= EPSILON || c.start >= 1 - EPSILON) continue;
    if (ticks.length > 0 && Math.abs(ticks[ticks.length - 1] - c.start) < EPSILON) continue;
    ticks.push(c.start);
  }
  return ticks;
}

/** The table-of-contents entry a spine position falls in: the last chapter starting at or before it; -1 before the first. */
export function chapterIndexForSpine(chapters: readonly ChapterStart[], spineIndex: number): number {
  let found = -1;
  chapters.forEach((c, i) => {
    if (c.spineIndex >= 0 && c.spineIndex <= spineIndex) found = i;
  });
  return found;
}
