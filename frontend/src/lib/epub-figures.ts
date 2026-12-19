/**
 * @file epub-figures.ts
 * @description Hides the figure blocks of a book chapter that have a caption but no picture. Some Project Gutenberg editions ship the plate captions without the plates ("The entreaties of several [Copyright 1894 by George Allen.]" inside a `figcenter` div that holds only an empty anchor), and a caption alone at the top of a page reads as a missing image. A figure that holds a picture, a drawing or a video is never touched; a block with real running text is never hidden.
 * Used by: components/books/EPUBReader (the content hook).
 */

const FIGURE_SELECTOR = 'figure, .figure, .figcenter, .figleft, .figright, .figcaption, .illus, .illustration';
const PICTURE_SELECTOR = 'img, svg, image, picture, video, canvas, object, embed, iframe';
/** A caption is a line or two; a longer block is the book's own text that happens to sit in a figure class. */
const CAPTION_MAX = 240;

/** Whether a figure-like element carries only a caption (or nothing): no picture, and little text. */
export function isPicturelessFigure(el: Element): boolean {
  if (el.querySelector(PICTURE_SELECTOR)) return false;
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text.length <= CAPTION_MAX;
}

/** Marks and hides every pictureless figure in the chapter document; returns how many were hidden. */
export function hidePicturelessFigures(doc: Document): number {
  let hidden = 0;
  doc.querySelectorAll(FIGURE_SELECTOR).forEach((el) => {
    if (el.hasAttribute('data-lh-no-picture') || !isPicturelessFigure(el)) return;
    // A figure nested in another figure is covered by the outer one.
    if (el.parentElement?.closest(FIGURE_SELECTOR) && isPicturelessFigure(el.parentElement.closest(FIGURE_SELECTOR) as Element)) return;
    el.setAttribute('data-lh-no-picture', '');
    (el as HTMLElement).style.setProperty('display', 'none', 'important');
    hidden += 1;
  });
  return hidden;
}
