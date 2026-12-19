/**
 * @file frame.ts
 * @description What a Lighthouse scene is drawn with: Frameer's clay frame plus the e-ink flag, the part of the day and the season. Under e-ink the frame arrives still (t 0, reduced) and scenes leave out light, beams, clouds and visitors.
 *
 * Used by: LhClay and every scene in scenes/.
 */
import type { ClayFrame } from '@frameer/clay/ClayCanvas';
import type { Phase } from '@frameer/clay/clay';
import type { Season } from '@/lib/pictures/season';

export type LhFrame = ClayFrame & {
  /** True on the e-ink theme: flat greys, still, no glow. */
  eink: boolean;
  /** The part of the day, from the clock. */
  phase: Phase;
  season: Season;
};

/** Draws one frame; returns true while something is still moving. */
export type LhDraw = (ctx: CanvasRenderingContext2D, frame: LhFrame) => boolean | void;
