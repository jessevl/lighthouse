/**
 * @file emptiesFeeds.ts
 * @description The clay objects of the reading places: the folded paper (caught up), the armchair (Read later), the postbox (follow your first site), two chairs at a small table (no comments), the tote (offline) and the letterbox (the Add dialog's website card). Grey, with one coral detail each.
 *
 * Used by: scenes/empties.
 */
import { material, type Clay } from '@frameer/clay/clay';
import type { LhFrame } from '../frame';
import { extrude, rect, rectAt } from '@frameer/clay/shapes';

export type SceneDraw = (K: Clay, f: LhFrame) => void;

export const FEEDS_OBJECTS = {
  letterbox(K, f) {
    const { g: G, coral } = K.pal;
    const c = K.c;
    // The flag rises and the letters fly in on a 2.6 s loop; still, it is up with the letters on their way.
    const p = f.reduced ? 0.6 : (f.t / 2600) % 1;
    K.shadow(0, 0, 0, 1.0, 0.16);
    K.box(-0.08, -0.08, 0, 0.16, 0.16, 0.9, G[6]);
    K.box(-0.55, -0.35, 0.9, 1.1, 0.7, 0.55, G[3]);
    K.poly([[-0.55, 0.35, 1.45], [0.55, 0.35, 1.45], [0.55, 0.0, 1.62], [-0.55, 0.0, 1.62]], material(G[3], K.pal).t);
    K.poly([[0.55, 0.35, 1.45], [0.55, -0.35, 1.45], [0.55, 0.0, 1.62]], G[3]);
    K.poly([[-0.4, 0.36, 1.15], [0.1, 0.36, 1.15], [0.1, 0.36, 1.2], [-0.4, 0.36, 1.2]], G[7]);
    const up = Math.min(1, p * 3);
    K.line([0.56, 0.1, 1.15], [0.56, 0.1 - Math.sin(up * 1.4) * 0.05, 1.15 + 0.6 * up + 0.05], G[6], 2);
    K.poly([[0.56, 0.1, 1.15 + 0.6 * up], [0.56, 0.1, 1.15 + 0.6 * up + 0.22], [0.56, -0.25, 1.15 + 0.6 * up + 0.22], [0.56, -0.25, 1.15 + 0.6 * up]], coral);
    if (f.eink) return;
    for (let i = 0; i < 2; i++) {
      const g = (p + i * 0.5) % 1;
      if (g >= 0.6) continue;
      c.globalAlpha = 1 - g / 0.6;
      K.poly(rectAt(-0.15, 0.6, 1.8 - g * 0.7, 0.22, 0.14, 0.4), G[0], G[4]);
      c.globalAlpha = 1;
    }
  },

  armchair(K) {
    const { g: G, coral } = K.pal;
    K.shadow(0, 0, 0, 1.5, 0.16);
    K.box(-0.7, -0.55, 0, 1.3, 1.1, 0.5, G[4]);
    K.box(-0.7, -0.55, 0.5, 0.3, 1.1, 0.75, G[4]);
    K.box(-0.4, -0.55, 0.5, 1.0, 0.25, 0.35, G[3]);
    K.box(-0.4, 0.3, 0.5, 1.0, 0.25, 0.35, G[3]);
    K.box(-0.35, -0.3, 0.5, 0.9, 0.6, 0.14, G[2]);
    // The book with a coral ribbon.
    K.box(-0.05, -0.15, 0.64, 0.45, 0.32, 0.08, G[6]);
    K.line([0.2, 0.17, 0.72], [0.22, 0.17, 0.5], coral, 2.5);
    // The side table with a small lamp.
    K.shadow(1.1, 0.4, 0, 0.4, 0.16);
    K.cyl(1.1, 0.4, 0, 0.06, 0.6, G[6]);
    K.cyl(1.1, 0.4, 0.6, 0.3, 0.05, G[5]);
    K.cyl(1.1, 0.4, 0.65, 0.12, 0.2, G[1], { topFill: G[6] });
  },

  tote(K) {
    const { g: G, coral } = K.pal;
    const c = K.c;
    const s = K.s;
    K.shadow(0, 0, 0, 1.1, 0.16);
    K.poly(rectAt(-0.15, 0.25, 0.9, 0.3, 0.06, 0.1), G[0], G[4]);
    K.poly(rectAt(0.15, 0.2, 1.0, 0.28, 0.06, -0.2), G[1], G[4]);
    K.box(-0.6, -0.25, 0, 1.2, 0.5, 0.95, material(G[2], K.pal));
    for (const x of [-0.3, 0.3]) {
      const [a, b] = K.p(x - 0.15, 0.25, 0.95);
      const [d, e] = K.p(x + 0.15, 0.25, 0.95);
      c.beginPath();
      c.moveTo(a, b);
      c.bezierCurveTo(a, b - 0.55 * s, d, e - 0.55 * s, d, e);
      c.strokeStyle = G[4];
      c.lineWidth = Math.max(2, 0.07 * s);
      c.stroke();
    }
    K.poly([[0.25, 0.26, 0.35], [0.5, 0.26, 0.35], [0.5, 0.26, 0.6], [0.25, 0.26, 0.6]], coral);
  },

  postbox(K) {
    const { g: G } = K.pal;
    K.shadow(0, 0, 0, 0.9, 0.16);
    K.box(-0.07, -0.07, 0, 0.14, 0.14, 1.0, G[6]);
    K.box(-0.4, -0.3, 1.0, 0.8, 0.6, 0.6, G[2]);
    K.poly([[-0.25, 0.31, 1.3], [0.25, 0.31, 1.3], [0.25, 0.31, 1.36], [-0.25, 0.31, 1.36]], G[7]);
    // The flag is down: nothing to collect yet.
    K.line([0.41, 0.15, 1.15], [0.41, 0.15, 1.45], G[6], 2);
    K.poly([[0.41, 0.15, 1.15], [0.41, -0.15, 1.15], [0.41, -0.15, 1.3], [0.41, 0.15, 1.3]], G[4]);
  },

  chairs(K) {
    const { g: G, coralLight } = K.pal;
    K.shadow(0, 0, 0, 1.6, 0.14);
    const chair = (x: number, y: number, back: 'x' | 'y') => {
      K.box(x - 0.3, y - 0.3, 0.4, 0.6, 0.6, 0.1, G[4]);
      for (const [a, b] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]] as const) K.line([x + a, y + b, 0], [x + a, y + b, 0.4], G[6], 1.5);
      if (back === 'x') K.box(x - 0.3, y - 0.3, 0.5, 0.08, 0.6, 0.6, G[4]);
      else K.box(x - 0.3, y - 0.3, 0.5, 0.6, 0.08, 0.6, G[4]);
    };
    chair(-0.9, 0, 'x');
    chair(0, -0.9, 'y');
    // The small table, a cup for each and one of them in the coral.
    K.cyl(0.15, 0.2, 0, 0.05, 0.5, G[6]);
    K.cyl(0.15, 0.2, 0.5, 0.42, 0.05, G[3]);
    K.cyl(0.0, 0.1, 0.55, 0.09, 0.14, G[1], { topFill: G[6] });
    K.cyl(0.32, 0.3, 0.55, 0.09, 0.14, material(coralLight, K.pal), { topFill: G[6] });
  },

  folded(K) {
    const { g: G } = K.pal;
    const r = rect(0, 0, 0.72, 0.46, 0.18);
    const [r0, r1, , r3] = r;
    if (!r0 || !r1 || !r3) return;
    K.shadow(0, 0, 0, 1.1, 0.16);
    extrude(K, r, 0, 0.1, G[1], G[0]);
    // A point on the paper, from its corner: u along the long side, v along the short.
    const L = (u: number, v: number): [number, number, number] => [r0[0] + (r1[0] - r0[0]) * u + (r3[0] - r0[0]) * v, r0[1] + (r1[1] - r0[1]) * u + (r3[1] - r0[1]) * v, 0.101];
    K.line(L(0.08, 0.14), L(0.7, 0.14), G[5], 2.5);
    K.poly([L(0.08, 0.3), L(0.5, 0.3), L(0.5, 0.75), L(0.08, 0.75)], G[3]);
    for (let i = 0; i < 4; i++) K.line(L(0.58, 0.32 + i * 0.12), L(0.92, 0.32 + i * 0.12), G[3], 1);
    // The glasses on top, folded.
    K.ring(0.05, 0.25, 0.12, 0.17, G[7], 2).ring(0.45, 0.12, 0.12, 0.17, G[7], 2).line([0.21, 0.19, 0.12], [0.29, 0.17, 0.12], G[7], 2);
  },
} satisfies Record<string, SceneDraw>;
