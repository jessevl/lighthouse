/**
 * @file slots.ts
 * @description Which `[data-video-slot]` element the video layer sits over, and how much of it shows, as pure choices. The stage slot of the video page wins while enough of it is on screen, then the floating window, then the band's thumbnail (the bar or the pill); scrolled (nearly) out of view, the stage gives way to them. A slot with no size (not on screen, or display: none) is not a candidate; none means the layer hides. The layer is clipped to what its scrolling ancestors and the window show, so it never draws over the stage's bar or edges.
 * Used by: components/watch/VideoHost.
 */

export type SlotName = 'stage' | 'float' | 'band';

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SlotInfo<T = unknown> {
  name: SlotName;
  rect: Box;
  /** False for visibility: hidden and the like. */
  visible?: boolean;
  /** How much of the slot is on screen, 0 to 1 (after clipping); unknown means all of it. */
  shown?: number;
  ref?: T;
}

/** Smaller than this, a slot is not there (a collapsed or hidden element). */
export const MIN_SLOT_SIZE = 2;
/** Less of the stage slot than this on screen, and the floating window or the band (if there is one) takes the video. */
export const MIN_STAGE_SHOWN = 0.3;
const PREFERENCE: SlotName[] = ['stage', 'float', 'band'];

export const isUsableSlot = (s: SlotInfo): boolean => s.visible !== false && s.rect.width >= MIN_SLOT_SIZE && s.rect.height >= MIN_SLOT_SIZE;

const largest = <T>(list: SlotInfo<T>[]): SlotInfo<T> => list.reduce((best, s) => (s.rect.width * s.rect.height > best.rect.width * best.rect.height ? s : best));

/** The slot to sit over: the first usable one of the most preferred name (the largest, if a name appears twice). A stage slot mostly scrolled away gives way to the band; with no band it keeps the video. */
export function pickSlot<T>(slots: SlotInfo<T>[]): SlotInfo<T> | null {
  const usable = slots.filter(isUsableSlot);
  for (const name of PREFERENCE) {
    const named = usable.filter((s) => s.name === name && (name !== 'stage' || (s.shown ?? 1) >= MIN_STAGE_SHOWN));
    if (named.length) return largest(named);
  }
  const stage = usable.filter((s) => s.name === 'stage');
  return stage.length ? largest(stage) : null;
}

export const sameBox = (a: Box | null, b: Box | null): boolean =>
  a === b || (!!a && !!b && Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5);

/** The part of `box` inside every clip box (scrolling ancestors, the window). Zero-sized when nothing shows. */
export function intersect(box: Box, clips: readonly Box[]): Box {
  let left = box.left;
  let top = box.top;
  let right = box.left + box.width;
  let bottom = box.top + box.height;
  for (const c of clips) {
    left = Math.max(left, c.left);
    top = Math.max(top, c.top);
    right = Math.min(right, c.left + c.width);
    bottom = Math.min(bottom, c.top + c.height);
  }
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** How much of `box` the visible part is, 0 to 1. */
export const shownFraction = (box: Box, visible: Box): number => (box.width > 0 && box.height > 0 ? (visible.width * visible.height) / (box.width * box.height) : 0);

/** The CSS `inset()` that cuts `box` down to `visible`, or '' when nothing is cut. */
export function clipInset(box: Box, visible: Box): string {
  const top = Math.max(0, visible.top - box.top);
  const left = Math.max(0, visible.left - box.left);
  const bottom = Math.max(0, box.top + box.height - (visible.top + visible.height));
  const right = Math.max(0, box.left + box.width - (visible.left + visible.width));
  if (top < 0.5 && left < 0.5 && bottom < 0.5 && right < 0.5) return '';
  const r = (n: number) => `${Math.round(n * 10) / 10}px`;
  return `inset(${r(top)} ${r(right)} ${r(bottom)} ${r(left)})`;
}

export type HostTarget = SlotName | 'none';
