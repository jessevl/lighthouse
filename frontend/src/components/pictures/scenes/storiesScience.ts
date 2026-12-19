/**
 * @file storiesScience.ts
 * @description The Science family beside the beaker: a telescope on its tripod, a microscope, a horseshoe magnet and a fossil in its stone. Used for the stories whose titles name them (a galaxy, a cell, a Jurassic seabed, a superconductor), and by the Space topic for the telescope.
 *
 * Used by: scenes/stories.
 */
import { material } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import { extrude, rect } from '@frameer/clay/shapes';
import { sparkle, type StoryDraw } from './storyKit';

export const STORIES_SCIENCE = {
  telescope(K, _f, { hue: H }) {
    const G = K.pal.g;
    const c = K.c;
    const w = K.s;
    const mid = material(H.mid, K.pal);
    K.shadow(0, 0, 0, 1.2, 0.15);
    const feet: readonly (readonly [number, number, number])[] = [[-0.55, -0.3, 0], [0.5, -0.25, 0], [0.05, 0.6, 0]];
    for (const foot of feet) K.line(foot, [0, 0, 0.85], G[6], Math.max(2, w * 0.04));
    K.line([-0.75, 0.25, 0.6], [0.75, -0.3, 1.45], mid.l, 0.24 * w);
    K.line([-0.75, 0.25, 0.6], [0.75, -0.3, 1.45], mid.t, 0.07 * w);
    const [ex, ey] = K.p(0.78, -0.31, 1.47);
    c.beginPath();
    c.ellipse(ex, ey, 0.13 * w, 0.1 * w, -0.5, 0, Math.PI * 2);
    c.fillStyle = G[7];
    c.fill();
    K.line([-0.75, 0.25, 0.6], [-0.95, 0.33, 0.5], G[6], 0.1 * w);
    sparkle(K, 1.2, -0.9, 2.1, 3, G[4]);
    sparkle(K, 0.6, -1.2, 2.3, 4, G[4]);
  },

  microscope(K, _f, { hue: H }) {
    const G = K.pal.g;
    const w = K.s;
    K.shadow(0, 0, 0, 1.1, 0.16);
    K.box(-0.5, -0.4, 0, 1.0, 0.8, 0.12, G[6]);
    K.line([-0.3, 0, 0.12], [-0.3, 0, 1.0], G[6], 0.16 * w).line([-0.3, 0, 1.0], [0.05, 0, 1.25], G[6], 0.16 * w);
    K.box(-0.25, -0.32, 0.45, 0.62, 0.62, 0.06, G[5]);
    K.poly([[-0.1, -0.12, 0.511], [0.3, -0.12, 0.511], [0.3, 0.08, 0.511], [-0.1, 0.08, 0.511]], G[0]);
    K.disc(0.1, -0.02, 0.512, 0.05, H.mid);
    K.line([0.1, 0, 1.45], [0.1, 0, 0.75], material(H.mid, K.pal).l, 0.17 * w).line([0.1, 0, 0.75], [0.1, 0, 0.6], G[7], 0.08 * w);
    K.line([0.1, 0, 1.45], [0.1, 0, 1.6], G[6], 0.12 * w);
  },

  magnet(K, _f, { hue: H }) {
    const G = K.pal.g;
    const c = K.c;
    const mid = material(H.mid, K.pal);
    K.shadow(0, 0, 0, 1.2, 0.15);
    K.box(-0.65, -0.45, 0, 0.26, 0.9, 0.26, mid);
    K.box(-0.39, -0.45, 0, 0.8, 0.26, 0.26, mid);
    K.box(0.41, -0.45, 0, 0.22, 0.26, 0.26, G[0]);
    K.box(-0.39, 0.19, 0, 0.8, 0.26, 0.26, mid);
    K.box(0.41, 0.19, 0, 0.22, 0.26, 0.26, G[0]);
    // Two field lines, dashed, from the open ends.
    c.save();
    c.setLineDash([2, 4]);
    for (const r of [0.45, 0.75]) {
      c.beginPath();
      for (let a = -1.2, i = 0; a <= 1.2; a += 0.2, i++) {
        const [px, py] = K.p(0.63 + Math.cos(a) * r * 0.6, Math.sin(a) * r, 0.13);
        if (i) c.lineTo(px, py);
        else c.moveTo(px, py);
      }
      c.strokeStyle = G[4];
      c.lineWidth = 1.2;
      c.stroke();
    }
    c.restore();
  },

  fossil(K, _f, { hue: H }) {
    const G = K.pal.g;
    const c = K.c;
    K.shadow(0, 0, 0, 1.3, 0.15);
    extrude(K, rect(0, 0, 0.85, 0.7, 0.1), 0, 0.22, G[3], G[2]);
    K.disc(0, 0, 0.221, 0.55, material(H.mid, K.pal).t);
    // The shell's spiral, wound inward.
    c.beginPath();
    for (let a = 0, i = 0; a < Math.PI * 6; a += 0.12, i++) {
      const r = 0.52 * Math.exp(-0.16 * (Math.PI * 6 - a));
      const [px, py] = K.p(Math.cos(a) * r, Math.sin(a) * r, 0.222);
      if (i) c.lineTo(px, py);
      else c.moveTo(px, py);
    }
    c.strokeStyle = mix(H.mid, G[7], 0.4);
    c.lineWidth = 1.8;
    c.stroke();
    for (let a = 0; a < Math.PI * 2; a += 0.35) K.line([Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0.222], [Math.cos(a) * 0.52, Math.sin(a) * 0.52, 0.222], mix(H.mid, G[7], 0.25), 1);
  },
} satisfies Record<string, StoryDraw>;
