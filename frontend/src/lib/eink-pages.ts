/**
 * @file eink-pages.ts
 * @description The paging maths of the e-ink list: lists page instead of scrolling, one screenful per page. Uniform rows (rows per page from the container and row height, the page of a row) and the general case of mixed row and header heights, where a group header is never left alone at the foot of a page.
 * Pure. Used by: components/entries/StoryList.
 */

/** How many rows of `rowHeight` fit in `containerHeight`; always at least one, so a page is never empty. */
export function rowsPerPage(containerHeight: number, rowHeight: number): number {
  if (!(rowHeight > 0)) return 1;
  return Math.max(1, Math.floor(containerHeight / rowHeight));
}

/** Pages needed for `total` items, `perPage` to a page; an empty list still has one (empty) page. */
export function pageCount(total: number, perPage: number): number {
  return Math.max(1, Math.ceil(total / Math.max(1, perPage)));
}

/** The page (0-based) that holds the item at `index`. */
export function pageOfIndex(index: number, perPage: number): number {
  return Math.max(0, Math.floor(index / Math.max(1, perPage)));
}

/** The [start, end) item indices of `page`, clamped to the list. */
export function pageRange(page: number, perPage: number, total: number): [number, number] {
  const start = Math.min(Math.max(0, page) * perPage, total);
  return [start, Math.min(start + perPage, total)];
}

export interface PagedItem {
  height: number;
  header?: boolean;
}

/**
 * Packs items into pages and returns the index each page starts at. The first page may be shorter (a lead block sits above it).
 * An item that does not fit starts the next page, and a header moves along with the first row after it. A page always takes
 * at least one item, so an item taller than a page cannot stall the layout.
 */
export function paginateItems(items: PagedItem[], pageHeight: number, firstPageHeight = pageHeight): number[] {
  const starts = [0];
  let used = 0;
  let limit = firstPageHeight;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    // A header needs room for the row that follows it as well.
    const need = item.header && items[i + 1] ? item.height + items[i + 1].height : item.height;
    const pageStart = starts[starts.length - 1];
    if (i > pageStart && used + need > limit) {
      starts.push(i);
      used = 0;
      limit = pageHeight;
    }
    used += item.height;
  }
  return starts;
}

/** The page of the item at `index` given the page start indices from paginateItems. */
export function pageOfItem(starts: number[], index: number): number {
  let page = 0;
  for (let p = 0; p < starts.length; p++) if (starts[p] <= index) page = p;
  return page;
}
