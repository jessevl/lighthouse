/**
 * @file bundle.ts
 * @description The bundle of Today's edition: printed sheets settle one by one into a pile and a coral band is tied round it. The edition's kind sets the bundle (a thin evening one, a thick weekend one with two bands). Reduced motion and e-ink draw the finished, tied bundle.
 *
 * Used by: scenes/editionScenes (the binding picture), scenes/objectsEdition (the offline picture).
 */
import { easeOut, hash, material, type Clay } from '@frameer/clay/clay';
import type { LhFrame } from '../frame';
import { extrude, rect } from '@frameer/clay/shapes';

/** Half the width and depth of a sheet, and its thickness. */
const W = 0.78;
const D = 0.55;
const TH = 0.045;
/** How long one binding cycle takes, in ms. */
const CYCLE_MS = 7600;

const clamp = (v: number): number => Math.max(0, Math.min(1, v));

/** The bundles an edition kind ties: how many sheets and how many bands. */
export const BUNDLES = { morning: { sheets: 9, bands: 1 }, evening: { sheets: 5, bands: 1 }, weekend: { sheets: 15, bands: 2 } } as const;
export type BundleKind = keyof typeof BUNDLES;

type Pt = [number, number];

/** One printed sheet: a title line, a picture block, a few lines of text. */
function sheet(K: Clay, i: number, x: number, y: number, z: number, a: number): void {
  const G = K.pal.g;
  const r = rect(x, y, W, D, a) as [Pt, Pt, Pt, Pt];
  extrude(K, r, z, TH, i % 2 ? G[1] : G[0]);
  const [r0, r1, , r3] = r;
  const L = (u: number, v: number): [number, number, number] => [r0[0] + (r1[0] - r0[0]) * u + (r3[0] - r0[0]) * v, r0[1] + (r1[1] - r0[1]) * u + (r3[1] - r0[1]) * v, z + TH + 0.001];
  K.line(L(0.08, 0.13), L(0.62, 0.13), G[5], 3);
  K.poly([L(0.08, 0.26), L(0.58, 0.26), L(0.58, 0.72), L(0.08, 0.72)], G[3]);
  for (let k = 0; k < 5; k++) K.line(L(0.66, 0.28 + k * 0.1), L(0.92, 0.28 + k * 0.1), G[3], 1);
  for (let k = 0; k < 2; k++) K.line(L(0.08, 0.8 + k * 0.08), L(0.58, 0.8 + k * 0.08), G[3], 1);
}

/** A coral band round the pile, climbing its side and then crossing its top. `b` is 0 to 1; `along` is the side it climbs. */
function band(K: Clay, top: number, b: number, along: 'x' | 'y'): void {
  const m = material(K.pal.coral, K.pal);
  const w = 0.07;
  const h = top * clamp(b * 2);
  const f = clamp(b * 2 - 1);
  if (along === 'y') {
    K.poly([[-w, D + 0.005, 0], [w, D + 0.005, 0], [w, D + 0.005, h], [-w, D + 0.005, h]], m.l);
    if (f > 0) K.poly([[-w, D + 0.005, top + 0.004], [w, D + 0.005, top + 0.004], [w, D - 2 * D * f, top + 0.004], [-w, D - 2 * D * f, top + 0.004]], m.t);
  } else {
    K.poly([[W + 0.005, -w, 0], [W + 0.005, w, 0], [W + 0.005, w, h], [W + 0.005, -w, h]], m.r);
    if (f > 0) K.poly([[W + 0.005, -w, top + 0.006], [W + 0.005, w, top + 0.006], [W - 2 * W * f, w, top + 0.006], [W - 2 * W * f, -w, top + 0.006]], m.t);
  }
}

/** Draws a bundle of `sheets` and `bands` as far as the frame's clock has got (all of it for a still frame). */
export function bundle(K: Clay, f: LhFrame, sheets: number, bands: number, still = false): void {
  const cyc = still || f.reduced || f.eink ? 1 : (f.t % CYCLE_MS) / CYCLE_MS;
  K.shadow(0, 0, 0, 1.5, 0.16);
  let shown = 0;
  for (let i = 0; i < sheets; i++) {
    const p = clamp((cyc - (i / sheets) * 0.55) / 0.1);
    if (p <= 0) break;
    const e = easeOut(p);
    const z = i * TH + (1 - e) * 1.4;
    const a = (hash(i) - 0.5) * 0.08 + (1 - e) * (hash(i + 9) - 0.5) * 0.7;
    K.c.globalAlpha = clamp(p * 4);
    sheet(K, i, (hash(i * 5) - 0.5) * 0.04, (hash(i * 7) - 0.5) * 0.04, z, a);
    K.c.globalAlpha = 1;
    shown = i + 1;
  }
  const top = shown * TH;
  const b = clamp((cyc - 0.62) / 0.14);
  if (shown === sheets && b > 0) {
    band(K, top, b, 'y');
    if (bands > 1) band(K, top + 0.003, clamp(b * 1.3 - 0.3), 'x');
  }
}

/** The footprint of a sheet, for the offline picture's dashed place. */
export const sheetFootprint = (x: number, y: number): [number, number, number][] => rect(x, y, W, D, 0).map(([px, py]): [number, number, number] => [px, py, 0]);
