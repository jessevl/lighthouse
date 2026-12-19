/**
 * @file coastKit.ts
 * @description The things the coast stands on its island: trees by season, a house with windows to light, and a boat that bobs. Split from coast.ts so each file stays small. Under e-ink everything is grey and the seasons show only in the snow.
 *
 * Used by: scenes/coast.
 */
import { material, type Clay, type Point3 } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import { clayHue } from '@frameer/clay/clayHue';
import { cone, extrude, roof } from '@frameer/clay/shapes';
import { dot } from '@frameer/clay/draw';
import type { LhFrame } from '../frame';
import type { Season } from '@/lib/pictures/season';

/** A tree standing on (x, y, z): a pine, or a round tree in the season's leaves (bare in winter). `snow` caps it. */
export function tree(K: Clay, f: LhFrame, x: number, y: number, z: number, kind: 'pine' | 'round', season: Season, snow: boolean): void {
  const G = K.pal.g;
  K.shadow(x, y, z, 0.35, 0.14);
  if (kind === 'pine') {
    K.cyl(x, y, z, 0.05, 0.15, G[6]);
    ([[0.15, 0.32, 0.45], [0.42, 0.25, 0.4], [0.66, 0.17, 0.34]] as const).forEach(([zz, r, h]) => {
      cone(K, x, y, z + zz, r, h, material(G[5], K.pal));
      if (snow) cone(K, x, y, z + zz + h * 0.55, r * 0.45, h * 0.45, material(G[0], K.pal));
    });
    return;
  }
  K.line([x, y, z], [x, y, z + 0.5], G[6], 2.2);
  if (season === 'winter') {
    K.line([x, y, z + 0.35], [x + 0.18, y + 0.05, z + 0.62], G[6], 1.4).line([x, y, z + 0.42], [x - 0.15, y + 0.08, z + 0.7], G[6], 1.4);
    if (snow) dot(K.c, ...K.p(x + 0.18, y + 0.05, z + 0.63), 1.6, G[0]);
    return;
  }
  const leaves = f.eink ? [G[2], G[3]] : seasonLeaves(K, season);
  const [top, low] = [leaves[0] ?? G[1], leaves[1] ?? G[2]];
  K.sphere(x - 0.12, y + 0.08, z + 0.5, 0.22, material(low, K.pal));
  K.sphere(x + 0.12, y - 0.04, z + 0.52, 0.21, material(low, K.pal));
  K.sphere(x, y + 0.02, z + 0.7, 0.25, material(top, K.pal));
  if (season === 'spring' && !f.eink) {
    const blossom = clayHue('pink', K.pal, false).fill;
    ([[0.1, 0.12, 0.8], [-0.12, 0.15, 0.62], [0.16, 0.0, 0.62]] as const).forEach((q) => dot(K.c, ...K.p(x + q[0], y + q[1], z + q[2]), 1.6, blossom));
  }
}

/** The crown colours of a round tree in a season (top, lower), from the greys pulled toward the season's hue. */
function seasonLeaves(K: Clay, season: Season): [string, string] {
  const G = K.pal.g;
  const green = clayHue('green', K.pal, false).fill;
  const orange = clayHue('orange', K.pal, false).fill;
  if (season === 'spring') return [G[1], G[2]];
  if (season === 'summer') return [mix(G[4], green, 0.7), mix(G[5], green, 0.7)];
  return [mix(orange, G[3], 0.5), mix(G[2], orange, 0.4)];
}

/** A house at (x, y) of w by d and h high with a gabled roof; its windows (the front ones by their left offset, one at the side) are given back in `lights` so dusk can light them. */
export function house(K: Clay, f: LhFrame, x: number, y: number, w: number, d: number, h: number, roofColour: string, wins: readonly number[], lights: Point3[][]): void {
  const G = K.pal.g;
  const z = 0.44;
  const wall = K.pal.dark && !f.eink ? G[4] : G[0];
  K.shadow(x + w / 2, y + d / 2, z, 0.7, 0.12);
  K.box(x, y, z, w, d, h, wall);
  roof(K, x, y, z + h, w, d, 0.3, roofColour, wall);
  const panes: Point3[][] = wins.map((u) => [[x + u, y + d + 0.004, z + h * 0.4], [x + u + 0.13, y + d + 0.004, z + h * 0.4], [x + u + 0.13, y + d + 0.004, z + h * 0.75], [x + u, y + d + 0.004, z + h * 0.75]]);
  panes.push([[x + w + 0.004, y + d * 0.35, z + h * 0.4], [x + w + 0.004, y + d * 0.65, z + h * 0.4], [x + w + 0.004, y + d * 0.65, z + h * 0.75], [x + w + 0.004, y + d * 0.35, z + h * 0.75]]);
  panes.forEach((q) => {
    K.poly(q, G[5]);
    lights.push(q);
  });
  K.poly([[x + w - 0.22, y + d + 0.004, z], [x + w - 0.1, y + d + 0.004, z], [x + w - 0.1, y + d + 0.004, z + h * 0.6], [x + w - 0.22, y + d + 0.004, z + h * 0.6]], G[6]);
}

const HULL: readonly (readonly [number, number])[] = [[-0.32, -0.13], [0.2, -0.13], [0.4, 0], [0.2, 0.13], [-0.32, 0.13]];
const at = (dx: number, dy: number): [number, number][] => HULL.map(([u, v]): [number, number] => [dx + u, dy + v]);

/** A boat on the water at (x, y): a plain one, a sailing one, or a held story's with a hull band in its feed's `band` colour. */
export function boat(K: Clay, t: number, x: number, y: number, opts: { sail?: boolean; band?: string }): void {
  const G = K.pal.g;
  const bob = t ? Math.sin(t / 900 + x) * 0.03 : 0;
  K.ring(x, y, 0.002, 0.5, mix(G[0], G[2], 0.3), 1, 0.7);
  const hull = at(x, y);
  if (opts.band) {
    // The band is a slice of the hull in the feed's colour, between two slices of clay.
    extrude(K, hull, bob, 0.05, G[0]);
    extrude(K, hull, bob + 0.05, 0.04, opts.band);
    extrude(K, hull, bob + 0.09, 0.04, G[0]);
  } else extrude(K, hull, bob, 0.13, G[0]);
  if (opts.sail) {
    K.line([x - 0.05, y, 0.13 + bob], [x - 0.05, y, 0.95 + bob], G[6], 1.4);
    K.poly([[x - 0.02, y, 0.2 + bob], [x - 0.02, y, 0.9 + bob], [x + 0.36, y, 0.2 + bob]], G[0], G[3]);
    K.poly([[x - 0.08, y, 0.25 + bob], [x - 0.08, y, 0.75 + bob], [x - 0.3, y, 0.25 + bob]], G[1], G[3]);
  } else K.box(x - 0.2, y - 0.09, 0.13 + bob, 0.24, 0.18, 0.14, G[2]);
}
