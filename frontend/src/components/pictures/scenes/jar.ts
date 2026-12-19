/**
 * @file jar.ts
 * @description The highlight jar: a glass jar with a lid and a label, and paper slips in it, one for each highlight in the highlight's colour, lying in layers inside. A new highlight drops a slip in from above. The glass is drawn last and see-through. Under e-ink the slips are six greys and nothing drops.
 * The slips lie in layers of three; the layers get closer together as the jar fills, so the 60th slip is still inside the glass.
 *
 * Used by: Pictures (JarCanvas).
 */
import { hash, material } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import { HUE_NAMES, type HueName } from '@frameer/lib/hues';
import { JAR_MAX } from '@/lib/pictures/jar';
import { clayFor } from '../draw';
import type { LhFrame } from '../frame';
import { clayHue } from '@frameer/clay/clayHue';
import { extrude, rect } from '@frameer/clay/shapes';
import { ease } from './vignette';

const R = 0.62;
/** The glass's inner radius: slips are clipped to it, and placed so their corners stay well inside. */
const INNER = 0.56;
/** A slip's half sizes. */
const SLIP = { w: 0.2, d: 0.085 } as const;
const JAR_H = 1.0;
const FLOOR = 0.04;
/** The room inside for slips: from the floor to this height. */
const FILL_TOP = 0.78;
const PER_LAYER = 3;

/** How long a new slip takes to fall in. */
export const DROP_MS = 700;

export interface SlipPlace {
  x: number;
  y: number;
  z: number;
  angle: number;
}

/** Where slip `i` of `n` lies: scattered around the middle, three to a layer, the layers spread to fit the jar. */
export function slipPlace(i: number, n: number): SlipPlace {
  const layers = Math.max(1, Math.ceil(n / PER_LAYER));
  const step = Math.min(0.07, (FILL_TOP - FLOOR) / layers);
  const ang = hash(i * 2.3) * Math.PI * 2;
  // The farthest corner of a slip is hypot(SLIP) = 0.22 from its middle, so a middle within 0.26 keeps it inside the inner radius.
  const r = 0.03 + hash(i * 5.7) * 0.23;
  return { x: Math.cos(ang) * r, y: Math.sin(ang) * r, z: FLOOR + Math.floor(i / PER_LAYER) * step, angle: hash(i * 9.1) * Math.PI };
}

/** The most slips that can be drawn. */
export const SLIP_LIMIT = JAR_MAX;

/** Draws the jar filling the box. `dropAt` is when the newest slip began to fall (the frame's `now` clock); returns true while it falls. */
export function drawJar(ctx: CanvasRenderingContext2D, f: LhFrame, slips: readonly HueName[], dropAt: number): boolean {
  const s = Math.min(f.w / 1.75, f.h / 2.3);
  const K = clayFor(ctx, f.w / 2, f.h * 0.5 + 0.9 * s * 0.5 + s * 0.12, s, f);
  const G = K.pal.g;
  const c = K.c;
  const still = f.reduced || f.eink;
  const n = Math.min(slips.length, SLIP_LIMIT);
  let moving = false;
  K.shadow(0, 0, 0, 1.2, 0.18);
  K.disc(0, 0, 0.02, R, mix(G[2], G[1], 0.5));
  // Slips lie in the glass: clipped to its inner outline (base ellipse, body, rim ellipse), so none shows outside it.
  const [bx, by, brx, bry] = K.ell(0, 0, FLOOR, INNER);
  const [, ty, , tury] = K.ell(0, 0, JAR_H - 0.04, INNER);
  c.save();
  c.beginPath();
  c.ellipse(bx, by, brx, bry, 0, 0, Math.PI * 2);
  c.rect(bx - brx, ty, brx * 2, by - ty);
  c.ellipse(bx, ty, brx, tury, 0, 0, Math.PI * 2);
  c.clip();
  const falling: (() => void)[] = [];
  for (let i = 0; i < n; i++) {
    const hue = slips[i];
    if (!hue) continue;
    const place = slipPlace(i, n);
    const newest = i === n - 1 && !still;
    const p = newest ? (f.now - dropAt) / DROP_MS : 1;
    const e = ease(p);
    if (p < 1) moving = true;
    const H = clayHue(hue, K.pal, f.eink);
    const col = f.eink ? G[1 + (HUE_NAMES.indexOf(hue) % 6)] ?? G[3] : mix(H.stroke, H.fill, 0.12);
    const lay = (): void => extrude(K, rect(place.x, place.y, SLIP.w, SLIP.d, place.angle), place.z + (1 - e) * 1.3, 0.03, material(col, K.pal));
    // A slip still falling is above the rim: it is drawn after the clip is released.
    if (e < 1) falling.push(() => {
      c.save();
      c.globalAlpha = Math.min(1, e * 3);
      lay();
      c.restore();
    });
    else lay();
  }
  c.restore();
  falling.forEach((draw) => draw());
  // The glass, over the slips: a see-through body, the rim, a lid and a blank label.
  c.save();
  c.globalAlpha = f.eink ? 0.5 : 0.22;
  K.cyl(0, 0, 0, R, JAR_H, { t: G[1], l: mix(G[1], G[2], 0.5), r: G[3], e: G[0] }, { open: true });
  c.restore();
  K.ring(0, 0, JAR_H, R, G[4], 1.5);
  K.cyl(0, 0, JAR_H, R * 0.8, 0.12, G[3], { topFill: mix(G[3], G[1], 0.4) });
  K.poly([[-0.32, R * 0.97, 0.5], [0.18, R * 0.97, 0.5], [0.18, R * 0.97, 0.78], [-0.32, R * 0.97, 0.78]], G[0], G[3]);
  K.line([-0.24, R, 0.68], [0.1, R, 0.68], G[5], 1.2).line([-0.24, R, 0.59], [0.02, R, 0.59], G[4], 1);
  return moving;
}
