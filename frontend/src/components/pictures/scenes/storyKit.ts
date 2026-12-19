/**
 * @file storyKit.ts
 * @description What every story object is drawn with: the feed's hue and the story's small variation (`seed`, 0 to 5), plus the two small things several objects share, a glass material and a four-pointed star. A story object is drawn once, still: a list of stories does not move.
 *
 * Used by: scenes/stories*.
 */
import type { Clay, ClayPalette, Material } from '@frameer/clay/clay';
import type { ClayHue } from '@frameer/clay/clayHue';
import type { LhFrame } from '../frame';

export interface StoryArgs {
  hue: ClayHue;
  /** 0 to 5: which small details this story has (a phone or not, how many coins). */
  seed: number;
}

export type StoryDraw = (K: Clay, f: LhFrame, a: StoryArgs) => void;

/** Pale glass: the lightest greys, so a beaker or a lens shows what is behind it. */
export function glass(pal: ClayPalette): Material {
  const G = pal.g;
  return { t: G[1], l: G[1], r: G[3], e: G[0] };
}

/** A small four-pointed star at a point of the scene. */
export function sparkle(K: Clay, x: number, y: number, z: number, r: number, fill: string): void {
  const [px, py] = K.p(x, y, z);
  const c = K.c;
  c.fillStyle = fill;
  c.beginPath();
  c.moveTo(px, py - r);
  c.lineTo(px + r * 0.3, py - r * 0.3);
  c.lineTo(px + r, py);
  c.lineTo(px + r * 0.3, py + r * 0.3);
  c.lineTo(px, py + r);
  c.lineTo(px - r * 0.3, py + r * 0.3);
  c.lineTo(px - r, py);
  c.lineTo(px - r * 0.3, py - r * 0.3);
  c.fill();
}
