/**
 * @file lightsOut.ts
 * @description The Lights out vignette: a reading chair, a side table with the open book, and a tall lamp behind the chair, on the one floating slab, with a window of night standing free behind it. No walls and no floor. The picture is always night. Closing the book puts the lamp out over 1.6 s: the warm light fades, the shade goes dark and the open book gives way to the closed one with its ribbon. Under e-ink or reduced motion the lamp is simply out at once and nothing glows.
 *
 * Used by: Pictures (LightsOutCanvas).
 */
import { material, type Clay } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import { clayFor } from '../draw';
import type { LhFrame } from '../frame';
import { fitTo, type Outline } from '@frameer/clay/fit';
import { clayHue } from '@frameer/clay/clayHue';
import { extrude, rounded } from '@frameer/clay/shapes';
import { LAMP_TOP, PAGE_CREAM } from './colours';
import { dusk, ease, floatingWindow, slab } from './vignette';

/** How long the lamp takes to go out. */
export const LAMP_OUT_MS = 1600;

const Z = 0.14;

/** Where the whole vignette lies on the screen at scale 1 (from the slab's corners, the window's top and sill, the lamp's shade), with a little for the shadow: the picture is fitted to its box by this, so no part is cut off. */
const EXTENT: Outline = { x0: -1.85, x1: 1.85, y0: -3.12, y1: 1.12 };

/** How lit the lamp is: 1 while reading, falling to 0 over `LAMP_OUT_MS` once the book is closed (`closedAt`, on the frame's `now` clock; null while reading). Instant when still. */
export function lampLevel(closedAt: number | null, now: number, still: boolean): number {
  if (closedAt === null) return 1;
  if (still) return 0;
  return 1 - Math.min(1, Math.max(0, (now - closedAt) / LAMP_OUT_MS));
}

/** Draws the picture; returns true while the lamp is going out. */
export function drawLightsOut(ctx: CanvasRenderingContext2D, frame: LhFrame, closedAt: number | null): boolean {
  // Always night: the window, the dusk tint and the far lighthouse all read the phase.
  const f: LhFrame = { ...frame, phase: 'night' };
  const still = f.reduced || f.eink;
  const lamp = lampLevel(closedAt, f.now, still);
  const { ox, oy, s } = fitTo(EXTENT, f.w, f.h, 0.04);
  const K = clayFor(ctx, ox, oy, s, f);
  floatingWindow(K, f, false);
  slab(K, f);
  const tableBook = sideTable(K, f, closedAt !== null);
  chair(K, f);
  const shade = standLamp(K, f, lamp);
  tableBook();
  dusk(ctx, f);
  glow(K, f, lamp);
  shade();
  return lamp > 0 && lamp < 1;
}

/** The armchair, facing the table: short legs, a base, two arms with a rolled top, a rounded seat cushion and a back with a rolled top. Back to front: legs, base, far arm, cushion, near arm, back. */
function chair(K: Clay, f: LhFrame): void {
  const G = K.pal.g;
  const cloth = f.eink ? G[5] : mix(clayHue('teal', K.pal, false).stroke, G[4], 0.45);
  const soft = f.eink ? G[3] : mix(cloth, G[1], 0.32);
  const wood = f.eink ? G[6] : mix(G[6], clayHue('brown', K.pal, false).stroke, 0.3);
  K.shadow(0.58, 0.0, Z, 0.7, 0.2);
  for (const [x, y] of [[0.25, -0.3], [0.25, 0.32], [0.9, -0.3], [0.9, 0.32]] as const) K.cyl(x, y, Z, 0.045, 0.1, wood);
  extrude(K, rounded(0.58, 0.01, 0.45, 0.38, 0.1), Z + 0.08, 0.14, cloth);
  const arm = (y: number): void => {
    extrude(K, rounded(0.5, y, 0.4, 0.08, 0.05), Z + 0.22, 0.2, cloth);
    extrude(K, rounded(0.5, y, 0.39, 0.105, 0.05), Z + 0.42, 0.06, soft);
  };
  arm(-0.28);
  extrude(K, rounded(0.52, 0.01, 0.34, 0.2, 0.08), Z + 0.22, 0.07, soft);
  extrude(K, rounded(0.52, 0.01, 0.31, 0.17, 0.07), Z + 0.29, 0.04, mix(soft, G[0], 0.2));
  arm(0.3);
  extrude(K, rounded(0.98, 0.01, 0.1, 0.38, 0.07), Z + 0.22, 0.5, cloth);
  extrude(K, rounded(0.97, 0.01, 0.115, 0.405, 0.07), Z + 0.72, 0.08, soft);
}

/** The side table and what lies on it. Returns the book's drawing, to be put on top. */
function sideTable(K: Clay, f: LhFrame, closed: boolean): () => void {
  const G = K.pal.g;
  const wood = mix(G[5], clayHue('brown', K.pal, false).stroke, f.eink ? 0 : 0.32);
  const x = -0.5;
  const y = 0.12;
  K.shadow(x, y, Z, 0.4, 0.16);
  K.cyl(x, y, Z, 0.05, 0.48, G[6]);
  K.cyl(x, y, Z + 0.48, 0.34, 0.05, wood);
  const top = Z + 0.53;
  const paper = f.eink ? G[0] : PAGE_CREAM;
  const coral = K.pal.coral;
  return () => {
    // The closed book stands in for the open one the moment the book is closed.
    if (closed) {
      const cover = f.eink ? G[4] : mix(clayHue('teal', K.pal, false).stroke, G[3], 0.4);
      K.box(x - 0.24, y - 0.17, top, 0.48, 0.34, 0.1, cover);
      K.poly([[x - 0.23, y + 0.172, top + 0.01], [x + 0.23, y + 0.172, top + 0.01], [x + 0.23, y + 0.172, top + 0.08], [x - 0.23, y + 0.172, top + 0.08]], paper);
      K.line([x + 0.02, y + 0.17, top + 0.1], [x + 0.04, y + 0.2, top + 0.02], coral, 2.5).line([x + 0.04, y + 0.2, top + 0.02], [x + 0.06, y + 0.22, top - 0.14], coral, 2.5);
      return;
    }
    const x0 = x - 0.27;
    const x1 = x + 0.27;
    const z = top + 0.01;
    K.poly([[x0, y - 0.17, z], [x1, y - 0.17, z], [x1, y, z + 0.06], [x0, y, z + 0.06]], paper);
    K.poly([[x0, y, z + 0.06], [x1, y, z + 0.06], [x1, y + 0.17, z], [x0, y + 0.17, z]], mix(paper, G[4], 0.25));
    for (let i = 0; i < 3; i++) K.line([x0 + 0.05, y - 0.13 + i * 0.04, z + 0.015 * (i + 1)], [x1 - 0.05, y - 0.13 + i * 0.04, z + 0.015 * (i + 1)], G[4], 0.8);
    K.line([x, y, z + 0.06], [x + 0.02, y + 0.2, z - 0.1], coral, 2);
  };
}

/** The tall lamp behind the chair; returns the shade, drawn after the dark so it can glow. */
function standLamp(K: Clay, f: LhFrame, lamp: number): () => void {
  const G = K.pal.g;
  const c = K.c;
  const x = 1.0;
  const y = -0.52;
  K.shadow(x, y, Z, 0.2, 0.14);
  K.cyl(x, y, Z, 0.17, 0.04, G[6]);
  K.line([x, y, Z + 0.04], [x, y, Z + 1.55], G[6], Math.max(1.6, K.s * 0.045));
  const [lx, ly] = K.p(x, y, Z + 1.5);
  const r = 0.34 * K.s;
  return () => {
    c.beginPath();
    c.moveTo(lx - r, ly + 0.1 * K.s);
    c.lineTo(lx - r * 0.6, ly - 0.38 * K.s);
    c.lineTo(lx + r * 0.6, ly - 0.38 * K.s);
    c.lineTo(lx + r, ly + 0.1 * K.s);
    c.closePath();
    c.fillStyle = material(G[1], K.pal).l;
    c.fill();
    c.beginPath();
    c.ellipse(lx, ly + 0.1 * K.s, r, r * 0.33, 0, 0, Math.PI * 2);
    c.fillStyle = f.eink ? G[3] : mix(G[5], LAMP_TOP, lamp);
    c.fill();
  };
}

/** The lamp's warm light over the chair and the table, fading with the lamp; none under e-ink. */
function glow(K: Clay, f: LhFrame, lamp: number): void {
  if (f.eink || lamp <= 0.02) return;
  const c = K.c;
  c.save();
  c.globalCompositeOperation = 'source-atop';
  K.glow(0.75, -0.3, 0.9, 2.4 * K.s, K.pal.warm, (K.pal.dark ? 0.34 : 0.3) * ease(lamp));
  c.globalCompositeOperation = 'screen';
  K.glow(0.1, 0.1, 0.5, 1.6 * K.s, K.pal.warm, 0.14 * lamp);
  c.restore();
}
