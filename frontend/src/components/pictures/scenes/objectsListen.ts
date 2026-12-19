/**
 * @file objectsListen.ts
 * @description The clay objects of the small Listen and Watch lists: the swept doormat (no new episodes), the basket (downloads), the record crate (history), the headphones on their stand (the player), the gramophone (shows), the wound reel (new videos), the popcorn (watch history) and the aerial on its chimney (channels). Grey, one coral detail each.
 *
 * Used by: scenes/empties.
 */
import { hash, material } from '@frameer/clay/clay';
import { dot } from '@frameer/clay/draw';
import { circleY } from '@frameer/clay/shapes';
import type { SceneDraw } from './emptiesFeeds';

export const LISTEN_OBJECTS = {
  mat(K) {
    const { g: G, coral } = K.pal;
    K.shadow(0, 0, 0, 1.25, 0.12);
    K.box(-0.85, -0.55, 0, 1.7, 1.1, 0.06, G[5]);
    K.box(-0.72, -0.44, 0.06, 1.44, 0.88, 0.012, G[4], { flat: true });
    for (let i = 0; i < 5; i++) K.line([-0.58 + i * 0.29, -0.38, 0.074], [-0.58 + i * 0.29, 0.38, 0.074], G[5], 1.2);
    // Swept: one coral stripe along the edge, the way a mat is straightened.
    K.line([-0.7, 0.3, 0.075], [0.7, 0.3, 0.075], coral, 2);
  },

  recordCrate(K) {
    const { g: G, coral } = K.pal;
    K.shadow(0, 0, 0, 1.15, 0.14);
    K.box(-0.6, -0.45, 0, 1.2, 0.9, 0.08, G[4]);
    K.box(-0.6, -0.45, 0.08, 1.2, 0.08, 0.6, G[3]);
    K.box(-0.6, -0.37, 0.08, 0.08, 0.74, 0.6, G[3]);
    // Nothing in it but the divider card, its tab in coral.
    K.poly([[-0.42, -0.06, 0.09], [0.36, -0.06, 0.09], [0.36, -0.06, 0.52], [-0.42, -0.06, 0.52]], G[1], G[3]);
    K.poly([[0.14, -0.06, 0.52], [0.34, -0.06, 0.52], [0.34, -0.06, 0.63], [0.14, -0.06, 0.63]], coral);
    K.box(-0.6, 0.37, 0.08, 1.2, 0.08, 0.45, G[3]);
    K.box(0.52, -0.37, 0.08, 0.08, 0.74, 0.45, G[3]);
    K.poly([[-0.16, 0.452, 0.33], [0.16, 0.452, 0.33], [0.16, 0.452, 0.42], [-0.16, 0.452, 0.42]], G[5]);
  },

  reel(K, f) {
    const { g: G, coral } = K.pal;
    const rot = f.reduced ? 0.4 : f.t / 3200;
    K.shadow(0.2, 0.15, 0, 1.15, 0.14);
    K.box(-0.28, -0.12, 0, 0.56, 0.36, 0.08, G[5]);
    circleY(K, 0, 0, 0.76, 0.66, G[5]);
    circleY(K, 0, 0.08, 0.76, 0.64, G[3]);
    circleY(K, 0, 0.085, 0.76, 0.4, G[6]);
    for (let i = 0; i < 5; i++) {
      const a = rot + (i * Math.PI * 2) / 5;
      circleY(K, Math.cos(a) * 0.5, 0.09, 0.76 + Math.sin(a) * 0.5, 0.08, G[4]);
    }
    circleY(K, 0, 0.09, 0.76, 0.08, G[2]);
    const w = Math.max(3, K.s * 0.1);
    K.line([0.38, 0.12, 0.2], [0.75, 0.45, 0.012], G[6], w).line([0.75, 0.45, 0.012], [1.15, 0.5, 0.012], G[6], w);
    // The leader of the film, wound and waiting, in coral.
    K.line([1.15, 0.5, 0.012], [1.32, 0.52, 0.012], coral, w);
  },

  phones(K) {
    const { g: G, coral } = K.pal;
    const c = K.c;
    const s = K.s;
    K.shadow(0, 0, 0, 0.85, 0.16);
    K.cyl(0, 0, 0, 0.42, 0.06, G[5]);
    K.line([0, 0, 0.06], [0, 0, 1.3], G[6], Math.max(2, s * 0.06));
    const [ax, ay] = K.p(-0.3, 0.3, 0.92);
    const [bx, by] = K.p(0.3, -0.3, 0.92);
    const [tx, ty] = K.p(0, 0, 1.34);
    c.beginPath();
    c.moveTo(bx, by);
    c.quadraticCurveTo(tx, ty - 0.42 * s, ax, ay);
    c.strokeStyle = G[6];
    c.lineWidth = Math.max(3, s * 0.1);
    c.lineCap = 'round';
    c.stroke();
    const cup = (x: number, y: number, back: boolean) => {
      const g = c.createLinearGradient(x - 0.2 * s, y, x + 0.2 * s, y);
      g.addColorStop(0, back ? G[5] : G[4]);
      g.addColorStop(1, G[6]);
      c.beginPath();
      c.ellipse(x, y + 0.12 * s, 0.17 * s, 0.25 * s, back ? -0.25 : 0.25, 0, Math.PI * 2);
      c.fillStyle = g;
      c.fill();
      c.beginPath();
      c.ellipse(x + (back ? 0.03 : -0.03) * s, y + 0.12 * s, 0.1 * s, 0.17 * s, back ? -0.25 : 0.25, 0, Math.PI * 2);
      c.fillStyle = G[3];
      c.fill();
    };
    cup(bx, by, true);
    cup(ax, ay, false);
    // The cable to the floor, its plug in coral.
    const cy0 = ay + 0.34 * s;
    const [ex, ey] = K.p(0.75, 0.55, 0.02);
    c.beginPath();
    c.moveTo(ax, cy0);
    c.bezierCurveTo(ax - 0.1 * s, cy0 + 0.6 * s, ex - 0.5 * s, ey + 0.1 * s, ex, ey);
    c.strokeStyle = G[6];
    c.lineWidth = Math.max(1.2, s * 0.03);
    c.stroke();
    K.line([0.75, 0.55, 0.02], [0.92, 0.62, 0.02], coral, Math.max(3, s * 0.08));
  },

  basket(K) {
    const { g: G } = K.pal;
    const c = K.c;
    K.shadow(0, 0, 0, 1.2, 0.16);
    K.cyl(0, 0, 0, 0.75, 0.6, G[4], { topFill: G[6] });
    for (let i = 0; i < 4; i++) K.ring(0, 0, 0.1 + i * 0.14, 0.75, G[5], 1, 0.8);
    K.ring(0, 0, 0.6, 0.75, material(G[4], K.pal).t, 2);
    // The handle, an arch over the rim.
    const [a, b] = K.p(-0.75, 0, 0.6);
    const [d, e] = K.p(0.75, 0, 0.6);
    c.beginPath();
    c.moveTo(a, b);
    c.bezierCurveTo(a, b - 1.1 * K.s, d, e - 1.1 * K.s, d, e);
    c.strokeStyle = G[5];
    c.lineWidth = 2.5;
    c.stroke();
  },

  gramophone(K, f) {
    const { g: G, coral, coralLight } = K.pal;
    const c = K.c;
    const s = K.s;
    K.shadow(0, 0, 0, 1.2, 0.16);
    K.box(-0.6, -0.5, 0, 1.2, 1.0, 0.4, G[5]);
    K.disc(0, 0, 0.41, 0.42, G[7]);
    K.disc(0, 0, 0.415, 0.12, coral);
    const [bx, by] = K.p(0.45, -0.35, 0.45);
    const [hx, hy] = K.p(-0.4, -0.2, 1.6);
    c.strokeStyle = G[6];
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(bx, by);
    c.quadraticCurveTo(bx + 0.2 * s, by - 0.8 * s, hx + 0.3 * s, hy + 0.15 * s);
    c.stroke();
    // The horn: a flared cone with its bell turned to the viewer.
    const mx = hx - 0.25 * s;
    const my = hy - 0.25 * s;
    const rx = 0.42 * s;
    const ry = 0.24 * s;
    const rot = -0.75;
    c.beginPath();
    c.moveTo(hx + 0.3 * s, hy + 0.15 * s);
    c.lineTo(mx - Math.sin(-rot) * ry - Math.cos(rot) * rx * 0.05, my + Math.cos(rot) * ry);
    c.ellipse(mx, my, rx, ry, rot, Math.PI * 0.5, Math.PI * 1.5);
    c.closePath();
    const g = c.createLinearGradient(mx, 0, hx + 0.3 * s, 0);
    g.addColorStop(0, G[3]);
    g.addColorStop(1, G[5]);
    c.fillStyle = g;
    c.fill();
    c.beginPath();
    c.ellipse(mx, my, rx, ry, rot, 0, Math.PI * 2);
    c.fillStyle = G[4];
    c.fill();
    c.beginPath();
    c.ellipse(mx + 0.03 * s, my + 0.03 * s, rx * 0.72, ry * 0.68, rot, 0, Math.PI * 2);
    c.fillStyle = f.eink ? G[6] : coralLight;
    c.fill();
  },

  popcorn(K) {
    const { g: G, coral } = K.pal;
    K.shadow(0, 0, 0, 1.0, 0.16);
    K.cyl(0, 0, 0, 0.55, 0.6, G[0]);
    for (let i = 0; i < 6; i++) {
      const a = -0.9 + i * 0.36;
      K.line([Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0.02], [Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0.58], i % 2 ? coral : G[0], 3);
    }
    for (let i = 0; i < 12; i++) K.sphere((hash(i) - 0.5) * 0.8, (hash(i * 3) - 0.5) * 0.6, 0.62 + hash(i * 7) * 0.25, 0.12, i % 3 ? G[1] : G[2]);
  },

  aerial(K) {
    const { g: G, coral } = K.pal;
    K.shadow(0, 0, 0, 1.0, 0.14);
    K.box(-0.7, -0.5, 0, 1.4, 1.0, 0.1, G[4]);
    K.box(-0.2, -0.2, 0.1, 0.4, 0.4, 0.55, G[3]);
    K.box(-0.25, -0.25, 0.65, 0.5, 0.5, 0.07, G[4]);
    K.line([0, 0, 0.72], [0, 0, 1.8], G[6], 2);
    for (const [z, half] of [[1.22, 0.55], [1.44, 0.44], [1.63, 0.33]] as const) K.line([-half, 0, z], [half, 0, z], G[6], 1.6);
    K.line([0, -0.35, 1.22], [0, 0.35, 1.22], G[6], 1.2);
    // The tip of the mast, listening, in coral.
    dot(K.c, ...K.p(0, 0, 1.82), Math.max(2, K.s * 0.05), coral);
  },
} satisfies Record<string, SceneDraw>;
