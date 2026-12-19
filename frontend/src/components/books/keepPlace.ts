/**
 * @file keepPlace.ts
 * @description Keeps the reader's place when the pages re-flow under her (the Reading settings card narrows the
 * spread on a wide screen and back). The first visible block is found before the layout changes; after the
 * reflow it is made to start a column (`break-before: column`), so the first visible paragraph is
 * the same one before, during and after, and the view is scrolled so that block starts the left page of the spread.
 * Without it the page that holds the position starts wherever the new column breaks fall (and epub.js aligns a jump
 * to a whole spread), often two paragraphs earlier. The mark lives in the chapter's document only and is replaced by the
 * next one; it never reaches the book's file.
 * Used by: EPUBReader.
 */

/** The attribute that marks the block holding the place. */
export const PLACE_ATTR = 'data-keeps-place';

const BLOCKS = new Set(['P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'FIGURE', 'DIV', 'SECTION', 'TR']);

/** The nearest block around a node (the paragraph a text node sits in), or null when there is none below the body. */
export function blockOf(node: Node | null | undefined): HTMLElement | null {
  let n: Node | null = node ?? null;
  while (n) {
    if (n.nodeType === 1) {
      const el = n as HTMLElement;
      if (el.tagName === 'BODY' || el.tagName === 'HTML') return null;
      if (BLOCKS.has(el.tagName)) return el;
    }
    n = n.parentNode;
  }
  return null;
}

/** Drops the earlier mark in a chapter's document. */
export function releasePlace(doc: Document): void {
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>(`[${PLACE_ATTR}]`))) {
    el.removeAttribute(PLACE_ATTR);
    el.style.removeProperty('break-before');
    el.style.removeProperty('-webkit-column-break-before');
  }
}

/** Marks a block so it starts a column (replacing the mark earlier in its chapter) and returns it. */
export function holdBlock(block: HTMLElement): HTMLElement {
  releasePlace(block.ownerDocument);
  block.setAttribute(PLACE_ATTR, '');
  block.style.setProperty('break-before', 'column');
  block.style.setProperty('-webkit-column-break-before', 'always');
  return block;
}

/**
 * The first block on the page: probes down the left text edge from the top (`hit` is `elementFromPoint` of the chapter
 * the page shows) and returns the first block it meets, null when nothing is there. epub.js's own start position skips
 * the tail of a paragraph that began on the page before, which is what she sees first, so the page is read as drawn.
 */
export function firstBlockAt(hit: (x: number, y: number) => Element | null | undefined, x: number, top: number, bottom: number, step = 8): HTMLElement | null {
  for (let y = top; y < bottom; y += step) {
    const block = blockOf(hit(x, y));
    if (block) return block;
  }
  return null;
}

/**
 * How far to scroll so a block's first line sits at the left page's text edge (`leftEdge`): the distance between where it
 * is (`left`) and where it should be, 0 within a pixel of rounding. epub.js aligns a jump to whole spreads and keeps the
 * old scroll offset through a resize, so after a reflow the block can start a right-hand page, or sit between pages.
 */
export function scrollToLeftPage(left: number, leftEdge: number): number {
  const d = Math.round(left - leftEdge);
  return Math.abs(d) < 2 ? 0 : d;
}
