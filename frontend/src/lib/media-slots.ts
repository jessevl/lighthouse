/**
 * @file media-slots.ts
 * @description Reading the slots a fixed media layer sits over: every `[data-video-slot]` (VideoHost, the YouTube
 * player) or `[data-tv-slot]` (TvHost, live TV) on the page, with its box, the part of it its scrolling ancestors
 * and the window let show, and whether it is visible. A scroller's `scroll-padding-top` is the band a bar covers at
 * its top (media-views.css): the slot is clipped below it, so the layer never lies over the bar. The choice between them is lib/youtube/slots' pickSlot.
 * Used by: components/watch/VideoHost, components/tv/TvHost.
 */
import { intersect, shownFraction, type Box, type SlotInfo, type SlotName } from './youtube/slots';

const toBox = (r: { left: number; top: number; width: number; height: number }): Box => ({ left: r.left, top: r.top, width: r.width, height: r.height });

/** The boxes that clip an element: every scrolling or clipping ancestor, and the window. */
export function clipsFor(el: HTMLElement): Box[] {
  const out: Box[] = [{ left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }];
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
      const box = toBox(p.getBoundingClientRect());
      const under = parseFloat(cs.scrollPaddingTop) || 0;
      out.push({ ...box, top: box.top + under, height: Math.max(0, box.height - under) });
    }
  }
  return out;
}

export interface ReadSlot extends SlotInfo<HTMLElement> {
  shownBox: Box;
}

/** The slots named by `attr` (`data-video-slot` or `data-tv-slot`) on the page now. */
export function readSlots(attr: 'data-video-slot' | 'data-tv-slot'): ReadSlot[] {
  const out: ReadSlot[] = [];
  document.querySelectorAll<HTMLElement>(`[${attr}]`).forEach((el) => {
    const name = el.getAttribute(attr);
    if (name !== 'stage' && name !== 'float' && name !== 'band') return;
    const rect = toBox(el.getBoundingClientRect());
    const shownBox = intersect(rect, clipsFor(el));
    out.push({ name: name as SlotName, rect, shownBox, shown: shownFraction(rect, shownBox), visible: getComputedStyle(el).visibility !== 'hidden', ref: el });
  });
  return out;
}
