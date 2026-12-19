/**
 * @file pigeonholes.ts
 * @description The pigeonholes: a wooden cabinet of open cubbies, three across and up to three high, one for each folder in the order the Feeds view lists them. Each holds one envelope for each site in its folder (five at most) in the folder's colour, the newest on top and in colour, the rest paper; a small label sits under each cubby. Empty cubbies stay empty. When a folder gains a site an envelope flies in from the left and settles into its cubby. Under e-ink and reduced motion nothing flies, and the envelopes are grey.
 *
 * Used by: Pictures (PigeonholeCanvas).
 */
import { hash } from '@frameer/clay/clay';
import { COLUMNS, type PigeonholeModel } from '@/lib/pictures/pigeonholes';
import { clayFor } from '../draw';
import type { LhFrame } from '../frame';
import { fitTo, outlineOf, type Outline } from '@frameer/clay/fit';
import { clayHue } from '@frameer/clay/clayHue';
import { extrude, rect } from '@frameer/clay/shapes';
import { ease } from './vignette';

const X0 = -1.5;
const Y0 = -0.5;
const DEPTH = 0.8;
const WIDTH = 3.0;
const CW = 0.92;
const CH = 0.82;
const GX = 0.1;
const GZ = 0.12;
const FLIGHT_MS = 1400;

export interface PigeonholeEvents {
  /** When an envelope was sent (`f.now`), and to which cubby (-1 for none). */
  at: number;
  target: number;
}

const heightOf = (rows: number): number => GZ + rows * (CH + GZ);

/** The cubby's position: columns left to right, the first row on top. */
function cell(k: number, rows: number): { xa: number; za: number } {
  const i = k % COLUMNS;
  const j = rows - 1 - Math.floor(k / COLUMNS);
  return { xa: X0 + GX + i * (CW + GX), za: GZ + j * (CH + GZ) };
}

const outlines = new Map<number, Outline>();
/** The screen extent of the cabinet with room for the flying envelope's start, per row count (measured once from a recording pass). */
function extentOf(rows: number, f: LhFrame): Outline {
  const known = outlines.get(rows);
  if (known) return known;
  const o = outlineOf((K) => K.box(X0, Y0, 0, WIDTH, DEPTH, heightOf(rows), f.pal.g[3]), f.pal);
  // Room on the left for the envelope's start, and a little below for the shadow.
  const wide = { x0: o.x0 - 0.3, x1: o.x1, y0: o.y0, y1: o.y1 + 0.12 };
  outlines.set(rows, wide);
  return wide;
}

/** Draws the cabinet; returns true while an envelope is in flight. */
export function drawPigeonholes(ctx: CanvasRenderingContext2D, f: LhFrame, m: PigeonholeModel, ev: PigeonholeEvents): boolean {
  const still = f.reduced || f.eink;
  const { ox, oy, s } = fitTo(extentOf(m.rows, f), f.w, f.h, 0.04);
  const K = clayFor(ctx, ox, oy, s, f);
  const G = K.pal.g;
  const y1 = Y0 + DEPTH;
  const rows = m.rows;
  const flight = still || ev.target < 0 ? 1 : (f.now - ev.at) / FLIGHT_MS;
  K.shadow(0, 0, 0, 2.3, 0.14);
  K.box(X0, Y0, 0, WIDTH, DEPTH, heightOf(rows), G[3]);
  for (let k = 0; k < rows * COLUMNS; k++) {
    const { xa, za } = cell(k, rows);
    const xb = xa + CW;
    const zb = za + CH;
    const open: [number, number, number][] = [
      [xa, y1 + 0.002, za],
      [xb, y1 + 0.002, za],
      [xb, y1 + 0.002, zb],
      [xa, y1 + 0.002, zb],
    ];
    K.poly(open, G[7]);
    K.c.save();
    K.path(open);
    K.c.clip();
    K.poly(
      [
        [xa, y1, za],
        [xb, y1, za],
        [xb, y1 - DEPTH + 0.1, za],
        [xa, y1 - DEPTH + 0.1, za],
      ],
      G[5],
    );
    K.poly(
      [
        [xa, y1, za],
        [xa, y1 - DEPTH + 0.1, za],
        [xa, y1 - DEPTH + 0.1, zb],
        [xa, y1, zb],
      ],
      G[6],
    );
    const cubby = m.cubbies[k];
    if (cubby) {
      const hue = clayHue(cubby.hue, K.pal, f.eink);
      // The envelope on its way is not in the cubby yet.
      const count = cubby.envelopes - (flight < 1 && k === ev.target ? 1 : 0);
      for (let e = 0; e < count; e++) {
        const tint = e === count - 1 ? hue.mid : e % 2 ? G[1] : G[0];
        extrude(K, rect(xa + CW / 2 + (hash(k * 5 + e) - 0.5) * 0.08, y1 - 0.32, 0.36, 0.26, (hash(k + e * 3) - 0.5) * 0.2), za + e * 0.05, 0.04, tint);
      }
    }
    K.c.restore();
    if (cubby) {
      K.poly(
        [
          [xa + 0.25, y1 + 0.004, za - 0.1],
          [xb - 0.25, y1 + 0.004, za - 0.1],
          [xb - 0.25, y1 + 0.004, za - 0.01],
          [xa + 0.25, y1 + 0.004, za - 0.01],
        ],
        G[1],
      );
      K.line([xa + 0.32, y1 + 0.006, za - 0.055], [xb - 0.32 - (k % 2) * 0.08, y1 + 0.006, za - 0.055], G[5], 1);
    }
  }
  if (flight >= 0 && flight < 1) {
    const cubby = m.cubbies[ev.target];
    if (cubby) {
      const { xa, za } = cell(ev.target, rows);
      const hue = clayHue(cubby.hue, K.pal, false);
      const top = heightOf(rows) * 0.7;
      const tz = za + (cubby.envelopes - 1) * 0.05;
      const e = ease(flight);
      const x = -2.1 + (xa + CW / 2 + 2.1) * e;
      const y = 1.3 + (y1 - 0.32 - 1.3) * e;
      const z = top + (tz - top) * e + Math.sin(e * Math.PI) * 0.6;
      if (flight > 0.8) {
        K.c.save();
        K.c.globalAlpha = (1 - flight) * 5;
      }
      extrude(K, rect(x, y, 0.36, 0.26, (1 - e) * 0.6), z, 0.04, hue.mid);
      if (flight > 0.8) K.c.restore();
    }
  }
  return flight >= 0 && flight < 1;
}
