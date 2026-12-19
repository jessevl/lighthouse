/**
 * @file storiesB.ts
 * @description The story objects of the other topics: design (four solids), books (a stack and glasses), nature (a potted tree), travel (a case and a map), space (a planet and its moon), photography (a camera), anything else (the folded paper), and the standing cup of the food family. Each stands on the feed's hue in the hue's own calm colour (`hue.mid`); the seed changes small details.
 *
 * Used by: scenes/stories.
 */
import { hash, material } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import { circleY, cone, extrude, rect } from '@frameer/clay/shapes';
import { sparkle, type StoryDraw } from './storyKit';

export const STORIES_B = {
  design(K, _f, { hue: H }) {
    const G = K.pal.g;
    K.shadow(0, 0, 0, 1.5, 0.15);
    K.box(-0.85, -0.3, 0, 0.6, 0.6, 0.6, G[2]);
    K.cyl(0.35, -0.55, 0, 0.3, 0.85, material(H.mid, K.pal));
    cone(K, -0.3, 0.7, 0, 0.3, 0.75, G[4]);
    K.sphere(0.45, 0.45, 0.32, 0.32, G[0]);
  },

  books(K, _f, { hue: H, seed: s }) {
    const G = K.pal.g;
    K.shadow(0, 0, 0, 1.3, 0.16);
    const cols = [G[4], material(H.mid, K.pal), G[2], G[5]];
    const n = 3 + (s % 2);
    // Page edges: a warm white that is not the cover's grey.
    const paper = mix(G[0], G[1], 0.5);
    for (let i = 0; i < n; i++) {
      const d = (hash(i + s) - 0.5) * 0.14;
      const w = 1.24 - i * 0.06;
      K.box(-0.62 + d, -0.42 - d, i * 0.2, w, 0.84, 0.2, cols[i % 4] ?? G[4]);
      const y = 0.42 - d + 0.001;
      K.poly([[-0.62 + d + 0.04, y, i * 0.2 + 0.04], [0.55 + d - i * 0.06, y, i * 0.2 + 0.04], [0.55 + d - i * 0.06, y, i * 0.2 + 0.16], [-0.62 + d + 0.04, y, i * 0.2 + 0.16]], paper);
    }
    // Glasses, folded on top.
    const z = n * 0.2 + 0.03;
    K.ring(-0.22, 0, z, 0.16, G[7], 2).ring(0.18, 0, z, 0.16, G[7], 2).line([-0.06, 0, z], [0.02, 0, z], G[7], 2);
    K.line([-0.38, 0, z], [-0.62, -0.3, z], G[7], 1.5).line([0.34, 0, z], [0.2, -0.38, z], G[7], 1.5);
  },

  nature(K, _f, { hue: H, seed: s }) {
    const G = K.pal.g;
    K.shadow(0, 0, 0, 1.2, 0.17);
    K.cyl(0, 0, 0, 0.42, 0.55, G[3], { topFill: G[6] });
    K.ring(0, 0, 0.55, 0.42, material(G[3], K.pal).t, 1.5);
    K.line([0, 0, 0.55], [0, 0, 1.2], G[6], 2).line([0, 0, 0.9], [0.35, 0.15, 1.3], G[6], 1.5).line([0, 0, 1.0], [-0.3, 0.2, 1.4], G[6], 1.5);
    const leaves: readonly (readonly [number, number, number, number])[] = [[0.0, -0.1, 1.55, 0.36], [-0.32, 0.2, 1.38, 0.3], [0.38, 0.16, 1.32, 0.32], [0.05, 0.3, 1.75, 0.24]];
    leaves.forEach(([a, b, z, r], i) => K.sphere(a, b, z, r, material(i % 2 ? H.mid : mix(H.mid, G[1], 0.3), K.pal)));
    if (s % 2) {
      K.box(0.6, 0.35, 0, 0.32, 0.22, 0.28, G[4]);
      K.line([0.92, 0.46, 0.22], [1.25, 0.46, 0.38], G[4], 3);
    }
  },

  travel(K, _f, { hue: H, seed: s }) {
    const G = K.pal.g;
    K.shadow(0, 0, 0, 1.4, 0.16);
    // The map, folded in two, behind the case.
    K.poly([[0.1, 0.55, 0.01], [0.6, 0.45, 0.01], [0.62, 0.95, 0.01], [0.12, 1.05, 0.01]], G[1], G[3]);
    K.poly([[0.6, 0.45, 0.01], [1.05, 0.55, 0.01], [1.07, 1.05, 0.01], [0.62, 0.95, 0.01]], G[2], G[3]);
    K.line([0.3, 0.7, 0.02], [0.85, 0.75, 0.02], G[5], 1.5);
    K.box(-0.6, -0.3, 0, 1.1, 0.55, 0.9, material(H.mid, K.pal));
    for (const x of [-0.35, 0.25]) K.line([x, 0.26, 0.02], [x, 0.26, 0.88], mix(H.mid, G[7], 0.4), 3);
    K.line([-0.2, 0, 0.9], [-0.2, 0, 1.05], G[6], 3).line([0.1, 0, 0.9], [0.1, 0, 1.05], G[6], 3).line([-0.2, 0, 1.05], [0.1, 0, 1.05], G[6], 3);
    K.poly([[0.51, 0.1, 0.45], [0.51, -0.1, 0.4], [0.51, -0.1, 0.2], [0.51, 0.1, 0.25]], G[0], G[4]);
    if (s % 2) K.poly([[-0.3, 0.26, 0.5], [-0.05, 0.26, 0.5], [-0.05, 0.26, 0.7], [-0.3, 0.26, 0.7]], G[1]);
  },

  space(K, _f, { hue: H, seed: s }) {
    const G = K.pal.g;
    const c = K.c;
    K.shadow(0, 0, 0, 1.0, 0.12);
    const [cx, cy] = K.p(0, 0, 1.0);
    const R = 0.52 * K.s;
    const rot = -0.32;
    // The ring goes behind the planet, then in front.
    c.beginPath();
    c.ellipse(cx, cy, R * 1.85, R * 0.5, rot, Math.PI, Math.PI * 2);
    c.strokeStyle = G[4];
    c.lineWidth = Math.max(2, R * 0.16);
    c.stroke();
    K.sphere(0, 0, 1.0, 0.52, material(H.mid, K.pal));
    c.beginPath();
    c.ellipse(cx, cy, R * 1.85, R * 0.5, rot, 0, Math.PI);
    c.stroke();
    const [mx, my] = K.p(Math.cos(2.2) * 1.1, Math.sin(2.2) * 1.1, 1.45);
    c.beginPath();
    c.arc(mx, my, R * 0.2, 0, Math.PI * 2);
    c.fillStyle = G[2];
    c.fill();
    const stars: readonly (readonly [number, number, number])[] = [[-1.0, 0.2, 1.9], [0.9, -0.7, 1.6], [0.7, 0.8, 2.0]];
    stars.forEach(([x, y, z], i) => sparkle(K, x, y, z, 3 + ((i + s) % 2), G[4]));
  },

  photo(K, _f, { hue: H }) {
    const G = K.pal.g;
    K.shadow(0, 0, 0, 1.2, 0.16);
    K.box(-0.65, -0.3, 0, 1.3, 0.6, 0.78, G[6]);
    K.box(-0.65, -0.3, 0.62, 1.3, 0.6, 0.16, G[5]);
    K.box(0.15, -0.15, 0.78, 0.35, 0.3, 0.14, G[5]);
    K.cyl(-0.4, -0.05, 0.78, 0.1, 0.06, material(H.mid, K.pal));
    circleY(K, -0.05, 0.31, 0.38, 0.32, G[4]);
    circleY(K, -0.05, 0.32, 0.38, 0.25, H.mid);
    circleY(K, -0.05, 0.33, 0.38, 0.14, G[7]);
    circleY(K, -0.1, 0.335, 0.45, 0.04, 'rgba(255,255,255,.7)');
  },

  paper(K, _f, { hue: H }) {
    const G = K.pal.g;
    K.shadow(0, 0, 0, 1.3, 0.14);
    extrude(K, rect(-0.05, 0.05, 0.8, 0.55, 0.12), 0, 0.06, G[1]);
    extrude(K, rect(0.05, -0.05, 0.75, 0.52, 0.12), 0.06, 0.04, G[0]);
    const r = rect(0.05, -0.05, 0.75, 0.52, 0.12);
    const [r0, r1, , r3] = r;
    if (!r0 || !r1 || !r3) return;
    // A point on the top sheet: u along the long side, v along the short.
    const L = (u: number, v: number): [number, number, number] => [r0[0] + (r1[0] - r0[0]) * u + (r3[0] - r0[0]) * v, r0[1] + (r1[1] - r0[1]) * u + (r3[1] - r0[1]) * v, 0.101];
    K.poly([L(0.08, 0.12), L(0.55, 0.12), L(0.55, 0.55), L(0.08, 0.55)], H.mid);
    for (let i = 0; i < 6; i++) K.line(L(0.62, 0.15 + i * 0.13), L(0.92, 0.15 + i * 0.13), G[3], 1.2);
    for (let i = 0; i < 2; i++) K.line(L(0.08, 0.68 + i * 0.13), L(0.55, 0.68 + i * 0.13), G[3], 1.2);
  },

  cup(K, _f, { hue: H, seed: s }) {
    const G = K.pal.g;
    const mid = material(H.mid, K.pal);
    K.shadow(0, 0, 0, 1.1, 0.15);
    // A saucer, a standing cup with its handle, and a spoon or a biscuit by the seed.
    K.cyl(0, 0, 0, 0.7, 0.05, G[2], { topFill: G[1] });
    K.cyl(0, 0, 0.05, 0.4, 0.5, mid, { topFill: mix(H.mid, G[7], 0.5) });
    K.ring(0, 0, 0.55, 0.4, mid.t, 1.5);
    K.ring(0.42, 0, 0.3, 0.14, H.mid, Math.max(2.5, K.s * 0.07));
    if (s % 2) K.line([0.2, 0.5, 0.06], [0.55, 0.3, 0.06], G[6], 2);
    else K.cyl(0.1, 0.5, 0.05, 0.12, 0.05, G[3]);
  },
} satisfies Record<string, StoryDraw>;
