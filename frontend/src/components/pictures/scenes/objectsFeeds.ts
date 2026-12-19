/**
 * @file objectsFeeds.ts
 * @description The clay objects of the places that take things in or keep things: a feed's empty pigeonhole, the bookend with a lens (no books match), the noticeboard (a subreddit), the crate of letters (an OPML file), the two books (an EPUB), the e-reader with a blank page (nothing saved here), the key ring (account) and the bedside lamp (reading, lit in the evening). Grey, one coral detail each.
 *
 * Used by: scenes/empties.
 */
import { material } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import { dot } from '@frameer/clay/draw';
import type { SceneDraw } from './emptiesFeeds';

export const SHELF_OBJECTS = {
  cubby(K) {
    const { g: G, coral } = K.pal;
    K.shadow(0, 0, 0, 1.05, 0.14);
    K.box(-0.55, -0.4, 0, 1.1, 0.8, 0.08, G[4]);
    K.box(-0.55, -0.4, 0.08, 1.1, 0.08, 0.78, G[4]);
    K.box(-0.55, -0.32, 0.08, 0.08, 0.72, 0.78, G[4]);
    K.box(0.47, -0.32, 0.08, 0.08, 0.72, 0.78, G[3]);
    K.box(-0.55, -0.4, 0.86, 1.1, 0.8, 0.08, G[3]);
    // The name card on the front, in coral.
    K.poly([[-0.22, 0.402, 0.875], [0.22, 0.402, 0.875], [0.22, 0.402, 0.93], [-0.22, 0.402, 0.93]], coral);
  },

  lens(K) {
    const { g: G, coral } = K.pal;
    const c = K.c;
    K.shadow(-0.1, 0, 0, 1.15, 0.14);
    K.box(-0.75, -0.35, 0, 0.75, 0.55, 0.06, G[5]);
    K.box(-0.75, -0.35, 0.06, 0.09, 0.55, 0.8, G[5]);
    c.globalAlpha = 0.45;
    K.disc(0.35, 0.3, 0.035, 0.3, G[1]);
    c.globalAlpha = 1;
    K.ring(0.35, 0.3, 0.04, 0.3, G[6], Math.max(3, K.s * 0.08));
    K.line([0.58, 0.53, 0.04], [0.98, 0.93, 0.04], coral, Math.max(4, K.s * 0.11));
  },

  noticeboard(K) {
    const { g: G, coral } = K.pal;
    K.shadow(0, 0.1, 0, 1.15, 0.14);
    for (const x of [-0.62, 0.62]) K.line([x, 0.1, 0], [x, 0.1, 1.05], G[6], Math.max(2, K.s * 0.06));
    K.poly([[-0.78, 0.1, 0.32], [0.78, 0.1, 0.32], [0.78, 0.1, 1.32], [-0.78, 0.1, 1.32]], G[5]);
    K.poly([[-0.7, 0.102, 0.38], [0.7, 0.102, 0.38], [0.7, 0.102, 1.26], [-0.7, 0.102, 1.26]], G[3]);
    const notes: readonly (readonly [number, number, number, number, string, string])[] = [
      [-0.6, 0.85, 0.42, 0.32, G[0], G[6]],
      [-0.1, 0.62, 0.38, 0.5, G[1], coral],
      [0.34, 0.9, 0.3, 0.28, G[0], G[6]],
    ];
    for (const [x, z, w, h, fill, pin] of notes) {
      K.poly([[x, 0.104, z], [x + w, 0.104, z], [x + w, 0.104, z + h], [x, 0.104, z + h]], fill);
      for (let i = 1; i < 3; i++) K.line([x + 0.05, 0.106, z + h - i * h * 0.3], [x + w - 0.06, 0.106, z + h - i * h * 0.3], G[4], 0.8);
      dot(K.c, ...K.p(x + w / 2, 0.11, z + h - 0.04), Math.max(1.8, K.s * 0.045), pin);
    }
  },

  letterCrate(K) {
    const { g: G, coral } = K.pal;
    K.shadow(0, 0, 0, 1.15, 0.14);
    K.box(-0.6, -0.42, 0, 1.2, 0.84, 0.07, G[4]);
    K.box(-0.6, -0.42, 0.07, 1.2, 0.07, 0.42, G[3]);
    K.box(-0.6, -0.35, 0.07, 0.07, 0.7, 0.42, G[3]);
    for (let i = 0; i < 5; i++) {
      const y = -0.24 + i * 0.13;
      const z = 0.07;
      const top = 0.62 + (i % 2) * 0.05;
      const x0 = -0.45 + (i % 3) * 0.03;
      K.poly([[x0, y, z], [x0 + 0.82, y, z], [x0 + 0.82, y, top], [x0, y, top]], i % 2 ? G[1] : G[0], G[3]);
      K.line([x0, y + 0.002, top], [x0 + 0.41, y + 0.002, top - 0.14], G[3], 0.8).line([x0 + 0.41, y + 0.002, top - 0.14], [x0 + 0.82, y + 0.002, top], G[3], 0.8);
      // One stamp, on the front letter, in coral.
      if (i === 4) K.poly([[x0 + 0.6, y + 0.003, top - 0.2], [x0 + 0.74, y + 0.003, top - 0.2], [x0 + 0.74, y + 0.003, top - 0.06], [x0 + 0.6, y + 0.003, top - 0.06]], coral);
    }
    K.box(-0.6, 0.35, 0.07, 1.2, 0.07, 0.3, G[3]);
    K.box(0.53, -0.35, 0.07, 0.07, 0.7, 0.3, G[3]);
  },

  bookStack(K, f) {
    const { g: G, coral } = K.pal;
    // Page edges: a warm white that is not the cover's grey; plain white under e-ink.
    const paper = f.eink ? G[0] : mix(G[0], G[2], 0.35);
    K.shadow(0, 0, 0, 1.1, 0.15);
    const book = (x: number, y: number, z: number, w: number, d: number, h: number, colour: string) => {
      K.box(x, y, z, w, d, h, colour);
      K.poly([[x + 0.06, y + d + 0.003, z + 0.03], [x + w - 0.03, y + d + 0.003, z + 0.03], [x + w - 0.03, y + d + 0.003, z + h - 0.03], [x + 0.06, y + d + 0.003, z + h - 0.03]], paper);
      K.poly([[x + w + 0.003, y + 0.04, z + 0.03], [x + w + 0.003, y + d - 0.03, z + 0.03], [x + w + 0.003, y + d - 0.03, z + h - 0.03], [x + w + 0.003, y + 0.04, z + h - 0.03]], mix(paper, G[3], 0.25));
    };
    book(-0.65, -0.42, 0, 1.25, 0.86, 0.2, G[5]);
    book(-0.5, -0.36, 0.2, 1.05, 0.74, 0.18, G[3]);
    // The ribbon hanging from the upper book.
    K.line([0.12, 0.38, 0.37], [0.16, 0.5, 0.06], coral, Math.max(2.5, K.s * 0.07));
  },

  reader(K) {
    const { g: G } = K.pal;
    K.shadow(0, 0, 0, 1.1, 0.16);
    K.box(-0.6, -0.8, 0, 1.2, 1.6, 0.08, G[6]);
    // A blank page: the screen and the first few grey lines of text.
    K.poly([[-0.5, -0.65, 0.081], [0.5, -0.65, 0.081], [0.5, 0.55, 0.081], [-0.5, 0.55, 0.081]], G[1]);
    for (let i = 0; i < 7; i++) K.line([-0.4, -0.5 + i * 0.15, 0.085], [0.4 - (i === 6 ? 0.3 : 0), -0.5 + i * 0.15, 0.085], G[5], 1);
  },

  keys(K) {
    const { g: G, coral } = K.pal;
    K.shadow(0, 0, 0, 1.0, 0.12);
    K.ring(0, 0, 0.03, 0.28, G[5], 3);
    for (const [ang, col] of [[0.5, G[4]], [1.9, G[5]]] as const) {
      const bx = Math.cos(ang) * 0.45;
      const by = Math.sin(ang) * 0.45;
      K.disc(bx, by, 0.03, 0.2, col);
      K.line([bx, by, 0.04], [Math.cos(ang), Math.sin(ang), 0.04], col, 3);
    }
    // The key to this server, tagged in coral.
    K.poly([[0.0, -0.35, 0.02], [0.32, -0.62, 0.02], [0.48, -0.45, 0.02], [0.16, -0.18, 0.02]], coral);
  },

  lamp(K, f) {
    const { g: G, coral, coralLight } = K.pal;
    const c = K.c;
    const s = K.s;
    // Lit in the evening and at night, when you read; never under e-ink, which has no light to give.
    const on = !f.eink && (f.phase === 'evening' || f.phase === 'night') ? 1 : 0;
    K.shadow(0, 0, 0, 1.3, 0.16);
    K.box(-0.7, -0.5, 0, 1.4, 1.0, 0.9, G[4]);
    K.line([-0.3, 0.5, 0.45], [0.3, 0.5, 0.45], G[6], 1);
    K.box(-0.05, 0.0, 0.9, 0.62, 0.42, 0.12, G[5]);
    K.line([0.25, 0.42, 1.02], [0.27, 0.42, 0.75], coral, 2.5);
    K.cyl(-0.35, -0.2, 0.9, 0.16, 0.08, G[6]);
    K.line([-0.35, -0.2, 0.98], [-0.35, -0.2, 1.55], G[6], 2);
    if (on) K.glow(-0.35, -0.2, 1.6, 2.2 * s, K.pal.warm, 0.38);
    const [lx, ly] = K.p(-0.35, -0.2, 1.45);
    const r = 0.38 * s;
    c.beginPath();
    c.moveTo(lx - r, ly);
    c.lineTo(lx - r * 0.55, ly - 0.5 * s);
    c.lineTo(lx + r * 0.55, ly - 0.5 * s);
    c.lineTo(lx + r, ly);
    c.closePath();
    c.fillStyle = material(G[2], K.pal).l;
    c.fill();
    c.beginPath();
    c.ellipse(lx, ly, r, r * 0.33, 0, 0, Math.PI * 2);
    c.fillStyle = f.eink ? G[3] : on ? coralLight : G[5];
    c.fill();
  },
} satisfies Record<string, SceneDraw>;
