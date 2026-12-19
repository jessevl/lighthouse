/**
 * @file endSet.ts
 * @description The set at the end of a video: a television on a low cabinet, a plant and a cushion on the one floating slab, no walls and no floor, drawn in the dark palette because the end card is a black screen. The set's screen glows with a cool light while a next video waits in Watch later, and is dark for "The end". One still frame; nothing moves and nothing plays by itself.
 *
 * Used by: Pictures (EndSetCanvas).
 */
import type { Clay } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import { clayFor, softGlow } from '../draw';
import type { LhFrame } from '../frame';
import { fitTo, type Outline } from '@frameer/clay/fit';
import { extrude, rounded } from '@frameer/clay/shapes';
import { LEAF, SET_GLOW_RGB, SET_PLAY, SET_REFLECTION, SET_SCREEN } from './colours';
import { face, slab } from './vignette';

const Z = 0.14;

/** Where the whole vignette lies on the screen at scale 1 (the slab's corners, the set's top, a little for the shadow). */
const EXTENT: Outline = { x0: -1.85, x1: 1.85, y0: -1.95, y1: 1.12 };

export function drawEndSet(ctx: CanvasRenderingContext2D, f: LhFrame, next: boolean): void {
  const { ox, oy, s } = fitTo(EXTENT, f.w, f.h, 0.04);
  const K = clayFor(ctx, ox, oy, s, f);
  slab(K, f);
  cabinet(K, f);
  tv(K, f, next);
  plant(K, f);
  cushion(K, f);
  if (next && !f.eink) {
    const [gx, gy] = K.p(-0.1, -0.2, Z + 0.4 + 0.45);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    softGlow(ctx, gx, gy, 1.5 * K.s, f.w, f.h, SET_GLOW_RGB, 0.22);
    ctx.restore();
  }
}

/** A low cabinet on short legs. */
function cabinet(K: Clay, f: LhFrame): void {
  const G = K.pal.g;
  K.shadow(-0.1, -0.5, Z, 0.95, 0.18);
  for (const x of [-0.8, 0.6]) for (const y of [-0.66, -0.24]) K.cyl(x, y, Z, 0.035, 0.05, G[7]);
  K.box(-0.95, -0.72, Z + 0.05, 1.7, 0.56, 0.34, f.eink ? G[5] : mix(G[5], G[4], 0.3));
  for (const x of [-0.45, 0.15]) K.line([x, -0.158, Z + 0.1], [x, -0.158, Z + 0.34], G[6], 1);
}

/** The set: a rounded frame on a short foot, its screen glowing or dark. */
function tv(K: Clay, f: LhFrame, next: boolean): void {
  const G = K.pal.g;
  const z = Z + 0.39;
  K.cyl(-0.1, -0.5, z, 0.12, 0.05, G[7]);
  K.box(-0.7, -0.6, z + 0.05, 1.2, 0.1, 0.7, G[7]);
  const y = -0.497;
  face(K, [-0.65, y, z + 0.72], [0.45, y, z + 0.72], [-0.65, y, z + 0.1], 320, 190, (c, W, H) => {
    if (next && !f.eink) {
      const g = c.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, SET_SCREEN[0]);
      g.addColorStop(1, SET_SCREEN[1]);
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
      c.fillStyle = SET_PLAY;
      c.beginPath();
      c.moveTo(138, 62);
      c.lineTo(138, 128);
      c.lineTo(196, 95);
      c.closePath();
      c.fill();
    } else {
      c.fillStyle = f.eink ? G[6] : G[8];
      c.fillRect(0, 0, W, H);
      c.fillStyle = SET_REFLECTION;
      c.beginPath();
      c.moveTo(20, 30);
      c.lineTo(110, 14);
      c.lineTo(60, 170);
      c.lineTo(10, 170);
      c.closePath();
      c.fill();
    }
  });
}

/** A plant in a pot: a few leafy lumps. */
function plant(K: Clay, f: LhFrame): void {
  const G = K.pal.g;
  K.shadow(1.0, -0.4, Z, 0.26, 0.15);
  K.cyl(1.0, -0.4, Z, 0.17, 0.28, G[4], { topFill: G[6] });
  [
    [0, 0, 0.62, 0.2],
    [-0.1, 0.05, 0.48, 0.15],
    [0.12, 0.02, 0.5, 0.14],
  ].forEach(([a, b, h, r], i) => K.sphere(1.0 + (a ?? 0), -0.4 + (b ?? 0), Z + (h ?? 0.5), r ?? 0.15, f.eink ? G[i ? 4 : 5] : mix(i ? G[4] : G[5], LEAF, 0.35)));
}

/** A cushion on the slab, a plain rounded pillow with a line across it, in a muted coral. */
function cushion(K: Clay, f: LhFrame): void {
  const G = K.pal.g;
  const muted = f.eink ? G[4] : mix(K.pal.coral, G[5], 0.5);
  K.shadow(-0.2, 0.3, Z, 0.5, 0.15);
  extrude(K, rounded(-0.2, 0.3, 0.3, 0.26, 0.1), Z, 0.12, muted);
  K.line([-0.45, 0.3, Z + 0.121], [0.05, 0.3, Z + 0.121], mix(muted, G[2], 0.4), 1);
}
