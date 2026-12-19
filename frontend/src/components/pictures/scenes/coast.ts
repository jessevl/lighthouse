/**
 * @file coast.ts
 * @description The end page's coast: the lighthouse on its island with pines, round trees and three houses, a jetty with boats, the sea with slow rings, and a sky of sun or stars, drifting clouds and a gull. It is lit by the edition (lib/pictures/coastLight): evening light for an evening edition, the clock's otherwise; the season shows in the leaves, the ground and the roofs; first of winter, midwinter and New Year's Eve add snow, lit trees and fireworks. The lamp is lit at dusk and at night with a slow sweep, and at any hour while the pointer is over the picture, when its beam turns toward it and eases back. Stories held for tomorrow wait as boats at the jetty's far end, their hull band in the feed's hue. Still frames (reduced motion, the rest after 14 s) show the lamp at its angle and no gull; under e-ink the picture is flat grey with no sun, light, cloud or gull and the beam never turns.
 *
 * Used by: Pictures (CoastCanvas).
 */
import { hash, type Point3 } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import type { HeldBoat } from '@/lib/pictures/coastBoats';
import type { CoastLight } from '@/lib/pictures/coastLight';
import { beamSettled, easeBeam, pointerAim, sweepAim, type BeamAim } from '@/lib/pictures/coastSky';
import { dot } from '@frameer/clay/draw';
import { clayFor, lighthouse, softGlow } from '../draw';
import type { LhFrame } from '../frame';
import { clayHue } from '@frameer/clay/clayHue';
import { extrude } from '@frameer/clay/shapes';
import { boat, house, tree } from './coastKit';
import { drawBeam, drawSky } from './coastSky';
import { CLOUD_WHITE, DOOR_LIGHT, duskTint, nightTint } from './colours';

/** The island's outline on the water. */
const ISLAND: readonly (readonly [number, number])[] = [[-2.5, -0.5], [-1.7, -1.9], [0.1, -2.3], [1.7, -1.5], [2.3, 0.1], [1.6, 1.5], [-0.1, 2.0], [-1.9, 1.3]];
/** Where the held stories' boats lie: one by the jetty's end, one beyond it, one inshore. */
const HELD_SLOTS: readonly (readonly [number, number])[] = [[3.3, 0.62], [2.7, 1.15], [3.25, 1.3]];
/** The picture is composed for this box; the scale follows the frame. */
/** A still frame rests the sweep at this time: the beam points right and out, as the reduced-motion frame does. */
const REST_SWEEP_MS = 500;
const BASE_W = 520;
const BASE_H = 320;
const BASE_SCALE = 44;
/** The lamp's place on the lighthouse (x, y, z in the island's units). */
const LAMP: readonly [number, number, number] = [-1.75, -1.15, 0.44 + 2.75 * 0.5];

export interface CoastInput {
  light: CoastLight;
  held: readonly HeldBoat[];
  /** The pointer in the picture's own pixels while it is over it, else null. */
  pointer: { x: number; y: number } | null;
  /** Where the beam is now; the draw moves it toward where it should point and keeps it here between frames. */
  beam: { current: BeamAim };
}

/** Draws the coast filling the frame; returns true while the beam is still turning. */
export function drawCoast(ctx: CanvasRenderingContext2D, f: LhFrame, input: CoastInput): boolean {
  const { pal, eink } = f;
  const G = pal.g;
  const c = ctx;
  const { phase, day } = input.light;
  const late = phase === 'evening' || phase === 'night';
  const winter = f.season === 'winter';
  const snowRoofs = winter || day === 'firstsnow';
  const sc = Math.min(f.w / BASE_W, f.h / BASE_H);
  const s = BASE_SCALE * sc;
  const K = clayFor(ctx, f.w / 2, f.h * 0.58, s, f);
  const blue = clayHue('blue', pal, eink).fill;
  const sea = eink ? G[2] : mix(G[2], blue, pal.dark ? 0.5 : 0.7);

  if (!eink) drawSky(c, pal, phase, f.w, f.h, s, f.t);

  K.cyl(0, 0, -0.25, 3.5, 0.25, mix(sea, G[5], 0.35), { topFill: sea });
  if (!eink) {
    for (let i = 0; i < 3; i++) {
      const p = f.reduced ? i / 3 : (f.t / 7000 + i / 3) % 1;
      K.ring(0, 0, 0, 2.6 + p * 0.8, mix(sea, G[0], 0.6), 1, (1 - p) * 0.8);
    }
  }
  extrude(K, ISLAND, 0, 0.32, G[4]);
  const green = clayHue('green', pal, eink).fill;
  const orange = clayHue('orange', pal, eink).fill;
  const ground = eink ? G[1] : { spring: mix(G[1], green, 0.6), summer: mix(G[2], green, 0.75), autumn: mix(G[2], orange, 0.45), winter: G[0] }[f.season];
  extrude(K, ISLAND.map(([x, y]) => [x * 0.9, y * 0.9] as const), 0.32, 0.12, mix(ground, G[3], 0.25), ground);

  // The lamp is lit by the beam's own strength, so it warms and cools with the pointer.
  const lamp = K.p(...LAMP);
  const target = input.pointer && !f.reduced && !eink ? pointerAim(input.pointer, { x: lamp[0], y: lamp[1] }, f.w, f.h, s) : sweepAim(f.reduced ? REST_SWEEP_MS : f.t, s, late && !eink);
  // A still frame goes straight to where the beam rests; a moving one eases toward it.
  const before = input.beam.current;
  const aim = f.reduced ? target : easeBeam(before, target, 33);
  input.beam.current = aim;
  const lit = !eink && aim.lit > 0.5;

  const lights: Point3[][] = [];
  const roofCol = snowRoofs ? G[0] : null;
  const warmRoof = mix(clayHue('orange', pal, eink).stroke, G[3], eink ? 1 : 0.35);
  const items: [number, () => void][] = [
    [-1.75 - 1.15, () => lighthouse(clayFor(c, ...K.p(-1.75, -1.15, 0.44), s * 0.5, f), { lit, glow: false, eink })],
    [1.35 - 0.95, () => tree(K, f, 1.35, -0.95, 0.44, 'pine', f.season, snowRoofs)],
    [-0.45 + 1.25, () => tree(K, f, -0.45, 1.25, 0.44, 'pine', f.season, snowRoofs)],
    [1.2 + 0.8, () => tree(K, f, 1.2, 0.8, 0.44, 'pine', f.season, snowRoofs)],
    [-1.0 - 0.6, () => tree(K, f, -1.0, -0.6, 0.44, 'round', f.season, snowRoofs)],
    [0.2 + 0.75, () => tree(K, f, 0.2, 0.75, 0.44, 'round', f.season, snowRoofs)],
    [-0.3 - 1.35, () => house(K, f, -0.65, -1.6, 0.75, 0.5, 0.5, roofCol ?? G[5], [0.12, 0.38], lights)],
    [0.65 - 0.45, () => {
      house(K, f, 0.35, -0.75, 0.6, 0.55, 0.55, roofCol ?? warmRoof, [0.1], lights);
      K.box(0.75, -0.62, 1.15, 0.1, 0.1, 0.22, G[6]);
    }],
    [-1.15 + 0.35, () => house(K, f, -1.45, 0.1, 0.55, 0.5, 0.42, roofCol ?? G[6], [0.1], lights)],
  ];
  items.sort((a, b) => a[0] - b[0]).forEach((q) => q[1]());

  // The jetty, then the boats: the scene's own two, or the held stories' tied at its far end.
  for (const x of [2.0, 2.5, 2.95]) K.line([x, 0.48, 0], [x, 0.48, 0.2], G[6], 2).line([x, 0.78, 0], [x, 0.78, 0.2], G[6], 2);
  K.box(1.7, 0.45, 0.2, 1.35, 0.35, 0.06, G[3]);
  const angle = f.reduced ? 0.78 : 0.78 + Math.sin(f.t / 11000) * 0.3;
  boat(K, f.t, Math.cos(angle) * 2.95, Math.sin(angle) * 2.95, { sail: true });
  if (input.held.length === 0) boat(K, f.t, 2.7, 1.12, {});
  input.held.forEach((b, i) => {
    const slot = HELD_SLOTS[i];
    if (slot) boat(K, f.t, slot[0], slot[1], { band: clayHue(b.hue, pal, eink).stroke });
  });

  // Chimney smoke in winter and after dark.
  if ((winter || late) && !f.reduced && !eink) {
    for (let i = 0; i < 4; i++) {
      const p = (f.t / 4200 + i / 4) % 1;
      c.globalAlpha = (1 - p) * 0.7;
      K.sphere(0.8 + p * 0.25, -0.57 - p * 0.1, 1.42 + p * 0.8, 0.06 + p * 0.08, G[1]);
      c.globalAlpha = 1;
    }
  }
  if (day === 'firstsnow' && !eink) {
    for (let i = 0; i < 26; i++) {
      const p = f.reduced ? hash(i * 2) : (f.t / 6000 + hash(i)) % 1;
      const [px, py] = K.p(-3 + hash(i * 3) * 6, -2.4 + hash(i * 5) * 5, 3.2 - p * 3);
      c.globalAlpha = Math.sin(p * Math.PI);
      dot(c, px, py, 1.6, pal.dark ? G[0] : CLOUD_WHITE);
      c.globalAlpha = 1;
    }
  }

  // Dusk: tint what is drawn, then light the windows and the lamp over it.
  if (late && !eink) {
    c.save();
    c.globalCompositeOperation = 'source-atop';
    c.fillStyle = phase === 'night' ? nightTint(pal.dark) : duskTint(pal.dark);
    c.fillRect(0, 0, f.w, f.h);
    c.restore();
    lights.forEach((q, i) => {
      if (phase === 'evening' && i % 3 === 2) return;
      K.poly(q, DOOR_LIGHT);
      const a = q[0];
      const b = q[2];
      if (a && b) K.glow((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, 0.5 * s, pal.warm, 0.35);
    });
  }
  if (lit) softGlow(c, lamp[0], lamp[1], 1.1 * s * aim.lit, f.w, f.h, pal.warm, 0.5);
  if (!eink) drawBeam(c, pal, late, lamp[0], lamp[1], aim, s);

  drawDay(K, f, day);
  return !f.reduced && !eink && !beamSettled(aim, target, s);
}

/** Midwinter's strings of lights on the two houses, and New Year's fireworks. */
function drawDay(K: ReturnType<typeof clayFor>, f: LhFrame, day: CoastLight['day']): void {
  const { pal, eink } = f;
  const G = pal.g;
  const c = K.c;
  if (day === 'midwinter') {
    const warm = eink ? G[0] : DOOR_LIGHT;
    const other = eink ? G[2] : clayHue('red', pal, false).stroke;
    ([[-0.65, -1.1, 0.94, 0.75], [0.35, -0.2, 0.99, 0.6]] as const).forEach(([x, y, z, w], j) => {
      for (let i = 0; i <= 6; i++) {
        const on = f.reduced || Math.floor(f.t / 700 + i + j) % 3 !== 0;
        const [px, py] = K.p(x - 0.05 + ((w + 0.1) * i) / 6, y + 0.07, z - 0.02 - Math.sin((i / 6) * Math.PI) * 0.06);
        dot(c, px, py, 1.7, on ? (i % 2 ? other : warm) : G[4]);
      }
    });
  }
  if (day === 'newyear' && !eink) {
    ([[-2.4, 2.6, 3.0, 0], [2.6, -2.2, 3.3, 0.45]] as const).forEach(([x, y, z, off]) => {
      const p = f.reduced ? 0.6 : (f.t / 3000 + off) % 1;
      if (p > 0.85) return;
      const [px, py] = K.p(x, y, z);
      const r = (1 - Math.pow(1 - p / 0.85, 3)) * 0.75 * K.s;
      c.globalAlpha = 1 - p / 0.85;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        c.beginPath();
        c.moveTo(px + Math.cos(a) * r * 0.5, py + Math.sin(a) * r * 0.5);
        c.lineTo(px + Math.cos(a) * r, py + Math.sin(a) * r);
        c.strokeStyle = clayHue(i % 2 ? 'pink' : 'yellow', pal, false).stroke;
        c.lineWidth = 1.6;
        c.stroke();
      }
      c.globalAlpha = 1;
    });
  }
}
