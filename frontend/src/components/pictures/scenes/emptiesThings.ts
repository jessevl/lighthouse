/**
 * @file emptiesThings.ts
 * @description The clay objects of the listening, watching and keeping places: the radio (Up next), the television with its knitted cover (Watch later), the shelf with one book (the library), the page with a pen and one coral stroke (highlights) and the empty card drawer with a lens (search). Grey, with one coral detail each.
 *
 * Used by: scenes/empties.
 */
import { material } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import { circleY, rectAt } from '@frameer/clay/shapes';
import { GLARE } from './colours';
import type { SceneDraw } from './emptiesFeeds';

export const THINGS_OBJECTS = {
  radio(K, f) {
    const { g: G, coral } = K.pal;
    K.shadow(0, 0, 0, 1.3, 0.16);
    K.box(-0.85, -0.35, 0, 1.7, 0.7, 1.0, G[4]);
    circleY(K, -0.35, 0.36, 0.5, 0.3, G[6]);
    for (let i = -2; i <= 2; i++) K.line([-0.35 + i * 0.1, 0.37, 0.28], [-0.35 + i * 0.1, 0.37, 0.72], G[5], 1);
    K.poly([[0.1, 0.36, 0.55], [0.7, 0.36, 0.55], [0.7, 0.36, 0.8], [0.1, 0.36, 0.8]], G[1]);
    // The needle drifts between stations while the picture is awake; it rests between them.
    const n = f.reduced ? 0.6 : 0.5 + Math.sin(f.t / 2000) * 0.25;
    K.line([0.1 + n * 0.6, 0.37, 0.57], [0.1 + n * 0.6, 0.37, 0.78], coral, 1.5);
    for (const x of [0.25, 0.55]) circleY(K, x, 0.36, 0.3, 0.08, G[6]);
    K.line([0.5, -0.2, 1.0], [0.9, -0.5, 1.7], G[6], 1.2);
  },

  tv(K, f) {
    const { g: G, coral } = K.pal;
    K.shadow(0, 0, 0, 1.3, 0.16);
    for (const [a, b] of [[-0.6, 0.3], [0.6, 0.3], [0.6, -0.3]] as const) K.line([a * 0.8, b, 0], [a * 0.8, b, 0.3], G[6], 2);
    K.box(-0.75, -0.45, 0.3, 1.5, 0.9, 1.0, G[4]);
    K.poly([[-0.6, 0.46, 0.45], [0.35, 0.46, 0.45], [0.35, 0.46, 1.15], [-0.6, 0.46, 1.15]], G[6]);
    K.poly([[-0.5, 0.465, 0.95], [-0.25, 0.465, 1.08], [-0.15, 0.465, 1.0], [-0.45, 0.465, 0.9]], GLARE);
    for (const z of [0.6, 0.85]) circleY(K, 0.55, 0.46, z, 0.07, G[6]);
    // The knitted cover on top, and the aerial.
    K.box(-0.8, -0.5, 1.3, 1.6, 1.0, 0.1, material(G[1], K.pal));
    for (let i = 0; i < 8; i++) K.line([-0.75 + i * 0.2, 0.5, 1.4], [-0.65 + i * 0.2, 0.5, 1.26], G[3], 1);
    K.line([-0.8, 0.51, 1.3], [0.8, 0.51, 1.3], f.eink ? G[6] : mix(coral, G[3], 0.4), 2);
    K.line([0, 0, 1.4], [-0.45, -0.2, 2.1], G[6], 1.3).line([0, 0, 1.4], [0.35, -0.35, 2.15], G[6], 1.3);
  },

  shelf(K) {
    const { g: G, coral } = K.pal;
    K.shadow(0, 0.1, 0, 1.4, 0.14);
    K.box(-1.0, -0.3, 0, 2.0, 0.6, 1.6, G[4]);
    for (const z of [0.1, 0.85]) K.poly([[-0.9, 0.3, z], [0.9, 0.3, z], [0.9, 0.3, z + 0.65], [-0.9, 0.3, z + 0.65]], G[7]);
    // One book leaning on a bookend, its spine in coral.
    K.poly([[-0.8, 0.31, 0.85], [-0.62, 0.31, 0.85], [-0.62, 0.31, 1.25], [-0.8, 0.31, 1.25]], G[2]);
    K.poly([[-0.62, 0.31, 0.85], [-0.55, 0.31, 0.85], [-0.55, 0.31, 1.2], [-0.62, 0.31, 1.32]], coral);
    K.cyl(0.5, 0.0, 0.1, 0.14, 0.2, G[5]);
    K.sphere(0.5, 0.0, 0.42, 0.14, G[3]);
  },

  highlighter(K, f) {
    const { g: G, coral, coralLight } = K.pal;
    K.shadow(0, 0, 0, 1.2, 0.12);
    K.poly(rectAt(0, 0, 0.02, 0.62, 0.82, 0.06), G[0], G[3]);
    for (let i = 0; i < 6; i++) K.line([-0.45, -0.6 + i * 0.22, 0.03], [0.4, -0.6 + i * 0.22, 0.03], G[3], 1);
    K.line([-0.45, -0.16, 0.03], [0.2, -0.16, 0.03], f.eink ? G[4] : coralLight, 5);
    K.line([0.35, 0.5, 0.1], [1.2, -0.1, 0.1], G[6], 6).line([0.35, 0.5, 0.1], [0.25, 0.57, 0.1], coral, 4);
  },

  drawer(K) {
    const { g: G, coral } = K.pal;
    K.shadow(0, 0, 0, 1.3, 0.16);
    K.box(-0.7, -0.6, 0, 1.2, 1.0, 1.1, G[4]);
    ([[-0.62, 0.12], [-0.08, 0.12], [-0.62, 0.62]] as const).forEach(([x, z]) => {
      K.poly([[x, 0.401, z], [x + 0.46, 0.401, z], [x + 0.46, 0.401, z + 0.4], [x, 0.401, z + 0.4]], G[3]);
      K.line([x + 0.17, 0.403, z + 0.2], [x + 0.29, 0.403, z + 0.2], G[6], 2);
    });
    // One drawer pulled out, empty.
    K.box(-0.08, 0.4, 0.62, 0.46, 0.55, 0.36, G[3]);
    K.poly([[-0.04, 0.44, 0.98], [0.34, 0.44, 0.98], [0.34, 0.91, 0.98], [-0.04, 0.91, 0.98]], G[6]);
    K.poly([[-0.08, 0.951, 0.62], [0.38, 0.951, 0.62], [0.38, 0.951, 0.98], [-0.08, 0.951, 0.98]], G[2]);
    K.line([0.09, 0.953, 0.8], [0.21, 0.953, 0.8], G[6], 2);
    // The lens in the coral, looking.
    K.line([0.75, 0.75, 0.04], [1.25, 1.05, 0.04], G[6], 4);
    K.c.globalAlpha = 0.5;
    K.disc(0.6, 0.62, 0.05, 0.22, G[1]);
    K.c.globalAlpha = 1;
    K.ring(0.6, 0.62, 0.05, 0.22, coral, 3);
  },
} satisfies Record<string, SceneDraw>;

