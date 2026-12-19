/**
 * @file empties.ts
 * @description Draws a place's clay object to fill its box. Each object is fitted by its own outline (fit.ts), measured once from a still frame, so every object fills the 168x120 slot the same way and the box never jumps when a scene moves. The soft shadow is given room too (shadowRoom), on the side away from the sun, so the box edge never cuts it.
 *
 * Used by: Pictures (EmptyCanvas).
 */
import type { ClayPalette } from '@frameer/clay/clay';
import type { EmptyObject } from '@/lib/pictures/emptyScenes';
import { clayFor } from '../draw';
import { fitTo, outlineOf, type Outline } from '@frameer/clay/fit';
import type { LhFrame } from '../frame';
import { FEEDS_OBJECTS, type SceneDraw } from './emptiesFeeds';
import { EDITION_OBJECTS } from './objectsEdition';
import { THINGS_OBJECTS } from './emptiesThings';
import { MOMENT_OBJECTS } from './moments';
import { SHELF_OBJECTS } from './objectsFeeds';
import { LISTEN_OBJECTS } from './objectsListen';

export const OBJECTS: Readonly<Record<EmptyObject, SceneDraw>> = { ...FEEDS_OBJECTS, ...THINGS_OBJECTS, ...LISTEN_OBJECTS, ...SHELF_OBJECTS, ...MOMENT_OBJECTS, ...EDITION_OBJECTS };

/** Objects whose drawing moves while the picture is awake (the radio's needle, the letters of the letterbox, the reel, the pressed keycap). */
const MOVING: ReadonlySet<EmptyObject> = new Set<EmptyObject>(['radio', 'letterbox', 'reel', 'keycaps']);

export const movesWhileAwake = (scene: EmptyObject): boolean => MOVING.has(scene);

/** Space left around an object, as a share of each side. */
const PAD = 0.05;

/** Objects that can give light: the glow spills round the lamp, so the outline gets room for it (in units of the scale) whether or not it is lit now; the object keeps one size by day and by night. */
const GLOW_ROOM: Partial<Record<EmptyObject, { above: number; side: number }>> = { lamp: { above: 0.9, side: 0.6 }, lightlit: { above: 1.3, side: 0.9 }, lightout: { above: 1.3, side: 0.9 } };

/** What the soft shadows add to an object's outline, in units of the scale. The cast shadow falls away from the sun, so the room goes on that side and the object sits toward the other; a canvas edge would cut the shadow into a visible box. */
export function shadowRoom(f: LhFrame): { left: number; right: number; below: number; above: number } {
  const sun = f.pal.sun;
  const base = 0.4;
  if (!sun || !sun.up) return { left: base, right: base, below: 0.45, above: 0.1 };
  const long = 0.5 + 1.5 * Math.min(1, sun.len);
  return { left: sun.dx < 0 ? long : base, right: sun.dx > 0 ? long : base, below: 0.45, above: 0.1 };
}

const outlines = new Map<EmptyObject, Outline>();

/** The outline of an object from a still, light frame; the same for every theme, since the geometry is. */
function outlineFor(scene: EmptyObject, pal: ClayPalette, f: LhFrame): Outline {
  const known = outlines.get(scene);
  if (known) return known;
  const still: LhFrame = { ...f, t: 0, reduced: true, eink: true };
  const outline = outlineOf((K) => OBJECTS[scene](K, still), pal);
  outlines.set(scene, outline);
  return outline;
}

/** Draws `scene` filling the frame's box. */
export function drawEmpty(ctx: CanvasRenderingContext2D, f: LhFrame, scene: EmptyObject): void {
  const o = outlineFor(scene, f.pal, f);
  const room = shadowRoom(f);
  const glow = GLOW_ROOM[scene] ?? { above: 0, side: 0 };
  const outline: Outline = { x0: o.x0 - Math.max(room.left, glow.side), x1: o.x1 + Math.max(room.right, glow.side), y0: o.y0 - Math.max(room.above, glow.above), y1: o.y1 + room.below };
  const { ox, oy, s } = fitTo(outline, f.w, f.h, PAD);
  OBJECTS[scene](clayFor(ctx, ox, oy, s, f), f);
}
