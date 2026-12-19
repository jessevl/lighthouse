/**
 * @file storiesA.ts
 * @description The story objects of the first seven topics: technology (a laptop and a phone), science (a beaker and a flask), food (a pot on a board), world (a globe), money (coins and a chart), sport (a ball and cones) and music (a sleeve and a record). Each stands on the feed's hue in the hue's own calm colour (`hue.mid`); the seed changes small details.
 *
 * Used by: scenes/stories.
 */
import { hash, material, type Point3 } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import { dot } from '@frameer/clay/draw';
import { circleY, cone } from '@frameer/clay/shapes';
import { glass, type StoryDraw } from './storyKit';

export const STORIES_A = {
  tech(K, _f, { hue: H, seed: s }) {
    const G = K.pal.g;
    K.shadow(0.1, 0, 0, 1.4, 0.16);
    K.box(-0.7, -0.45, 0, 1.4, 0.95, 0.06, G[3]);
    K.poly([[-0.6, -0.12, 0.061], [0.6, -0.12, 0.061], [0.6, 0.3, 0.061], [-0.6, 0.3, 0.061]], G[4]);
    K.poly([[-0.2, 0.36, 0.061], [0.2, 0.36, 0.061], [0.2, 0.46, 0.061], [-0.2, 0.46, 0.061]], G[4]);
    // A point on the lifted screen: u across, v up it, dy off its plane.
    const at = (u: number, v: number, dy = 0): Point3 => [u, -0.45 - 0.16 * v + dy, 0.06 + 0.9 * v];
    K.poly([at(-0.7, 0, -0.04), at(0.7, 0, -0.04), at(0.7, 1, -0.04), at(-0.7, 1, -0.04)], G[5]);
    K.poly([at(-0.7, 0), at(0.7, 0), at(0.7, 1), at(-0.7, 1)], G[6]);
    K.poly([at(-0.62, 0.08, 0.002), at(0.62, 0.08, 0.002), at(0.62, 0.92, 0.002), at(-0.62, 0.92, 0.002)], H.mid);
    if (s % 2) K.poly([at(-0.5, 0.5, 0.004), at(-0.05, 0.5, 0.004), at(-0.05, 0.82, 0.004), at(-0.5, 0.82, 0.004)], H.fill);
    for (let i = 0; i < 3; i++) K.line(at(s % 2 ? 0.05 : -0.5, 0.74 - i * 0.2, 0.004), at(0.5 - i * 0.12, 0.74 - i * 0.2, 0.004), H.fill, 1.5);
    if (s % 3 !== 1) {
      K.box(0.82, 0.05, 0, 0.3, 0.5, 0.04, G[6]);
      K.poly([[0.85, 0.08, 0.041], [1.09, 0.08, 0.041], [1.09, 0.52, 0.041], [0.85, 0.52, 0.041]], G[7]);
    }
  },

  science(K, _f, { hue: H, seed: s }) {
    const G = K.pal.g;
    const c = K.c;
    const mid = material(H.mid, K.pal);
    K.shadow(0, 0, 0, 1.4, 0.16);
    K.cyl(-0.4, 0, 0, 0.32, 0.5, mid, { topFill: mix(H.mid, G[0], 0.3) });
    c.globalAlpha = 0.38;
    K.cyl(-0.4, 0, 0, 0.36, 0.95, glass(K.pal), { open: true });
    c.globalAlpha = 1;
    K.ring(-0.4, 0, 0.95, 0.36, G[4], 1.2);
    // Bubbles, caught at three heights.
    for (let i = 0; i < 3; i++) {
      const f = i / 3;
      c.globalAlpha = 1 - f;
      K.sphere(-0.45 + i * 0.08, 0.02, 0.15 + f * 0.33, 0.04, G[0]);
      c.globalAlpha = 1;
    }
    K.sphere(0.5, 0.25, 0.32, 0.32, material(mix(H.mid, G[1], 0.25), K.pal));
    K.cyl(0.5, 0.25, 0.55, 0.09, 0.45, glass(K.pal));
    K.cyl(0.5, 0.25, 1.0, 0.1, 0.1, G[4]);
    if (s % 2) {
      K.box(0.2, -0.75, 0, 0.7, 0.2, 0.25, G[4]);
      for (let i = 0; i < 3; i++) K.cyl(0.32 + i * 0.22, -0.65, 0.05, 0.06, 0.55, i === 1 ? mid : glass(K.pal));
    }
  },

  food(K, _f, { hue: H, seed: s }) {
    const G = K.pal.g;
    const mid = material(H.mid, K.pal);
    K.shadow(0, 0, 0, 1.5, 0.15);
    K.box(-1.0, -0.6, 0, 2.0, 1.2, 0.08, G[3]);
    K.box(-0.82, -0.08, 0.08, 0.1, 0.16, 0.1, mid);
    K.box(0.72, -0.08, 0.08, 0.1, 0.16, 0.1, mid);
    K.cyl(0, 0, 0.08, 0.62, 0.55, mid);
    K.cyl(0, 0, 0.63, 0.64, 0.05, material(mix(H.mid, G[0], 0.2), K.pal));
    K.sphere(0, 0, 0.76, 0.08, G[6]);
    K.sphere(0.62, 0.48, 0.2, 0.13, G[2]);
    if (s % 2) K.sphere(0.38, 0.6, 0.18, 0.11, G[4]);
  },

  world(K, _f, { hue: H, seed: s }) {
    const G = K.pal.g;
    const c = K.c;
    K.shadow(0, 0, 0, 1.0, 0.18);
    K.cyl(0, 0, 0, 0.36, 0.08, G[5]);
    K.line([0, 0, 0.08], [0, 0, 0.35], G[6], 3);
    const [cx, cy, R] = K.sphere(0, 0, 1.0, 0.6, material(H.mid, K.pal));
    c.save();
    c.beginPath();
    c.arc(cx, cy, R, 0, Math.PI * 2);
    c.clip();
    const lands: readonly (readonly [number, number, number, number])[] = [[0.1, -0.3, 0.42, 0.26], [0.55, 0.2, 0.3, 0.38], [0.95, -0.1, 0.36, 0.2], [1.35, 0.35, 0.22, 0.18]];
    for (const [u, v, a, b] of lands) {
      const x = cx + (((u + hash(s) * 2) % 2) - 1) * R * 1.4;
      c.beginPath();
      c.ellipse(x, cy + v * R, a * R, b * R, 0.3, 0, Math.PI * 2);
      c.fillStyle = mix(H.fill, H.mid, 0.25);
      c.fill();
    }
    const g = c.createRadialGradient(cx - R * 0.4, cy - R * 0.4, R * 0.1, cx, cy, R * 1.05);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, `rgba(${K.pal.shade},.28)`);
    c.fillStyle = g;
    c.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    c.restore();
    c.beginPath();
    c.arc(cx, cy, R * 1.14, -2.4, 0.9);
    c.strokeStyle = G[5];
    c.lineWidth = 2.5;
    c.stroke();
  },

  money(K, _f, { hue: H, seed: s }) {
    const G = K.pal.g;
    const mid = material(H.mid, K.pal);
    K.shadow(0, 0, 0, 1.4, 0.15);
    const stacks: [number, number, number][] = [[-0.55, 0.3, 4 + (s % 3)], [0.05, 0.55, 7 + (s % 2)], [-0.05, -0.2, 3]];
    stacks.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (const [x, y, n] of stacks) {
      for (let i = 0; i < n; i++) {
        const top = i === n - 1;
        K.cyl(x, y, i * 0.085, 0.3, 0.08, top ? mid : i % 2 ? G[3] : G[4], top ? { topFill: mix(H.mid, G[0], 0.3) } : {});
      }
    }
    const bars: readonly (readonly [number, number, number])[] = [[0.55, -0.6, 0.35], [0.85, -0.6, 0.6], [1.15, -0.6, 0.9]];
    bars.forEach(([x, y, h], i) => K.box(x - 0.12, y, 0, 0.24, 0.24, h, i === 2 ? mid : G[2 + i]));
  },

  sport(K, _f, { hue: H, seed: s }) {
    const G = K.pal.g;
    const c = K.c;
    const mid = material(H.mid, K.pal);
    K.shadow(0, 0, 0, 1.4, 0.15);
    cone(K, 0.75, -0.45, 0, 0.22, 0.6, mid);
    K.cyl(0.75, -0.45, 0, 0.3, 0.04, mid);
    const [cx, cy, R] = K.sphere(-0.1, 0.15, 0.45, 0.45, G[0]);
    c.save();
    c.beginPath();
    c.arc(cx, cy, R, 0, Math.PI * 2);
    c.clip();
    c.strokeStyle = H.mid;
    c.lineWidth = Math.max(2, R * 0.12);
    c.beginPath();
    c.arc(cx - R * 1.25, cy, R * 0.95, -0.9, 0.9);
    c.stroke();
    c.beginPath();
    c.arc(cx + R * 1.25, cy, R * 0.95, Math.PI - 0.9, Math.PI + 0.9);
    c.stroke();
    c.restore();
    if (s % 2) {
      cone(K, -0.85, 0.75, 0, 0.18, 0.5, mid);
      K.cyl(-0.85, 0.75, 0, 0.25, 0.04, mid);
    }
  },

  music(K, _f, { hue: H }) {
    const G = K.pal.g;
    K.shadow(0.1, 0.1, 0, 1.5, 0.15);
    K.poly([[-0.85, -0.35, 0], [0.55, -0.35, 0], [0.55, -0.55, 1.3], [-0.85, -0.55, 1.3]], H.mid);
    K.poly([[-0.85, -0.35, 0], [-0.85, -0.38, 0], [-0.85, -0.58, 1.3], [-0.85, -0.55, 1.3]], G[5]);
    circleY(K, -0.15, -0.45 + 0.004, 0.65, 0.42, mix(H.mid, H.fill, 0.35));
    K.box(-0.2, -0.05, 0, 1.2, 1.0, 0.2, G[5]);
    K.disc(0.4, 0.45, 0.205, 0.46, G[7]);
    for (const r of [0.38, 0.3]) K.ring(0.4, 0.45, 0.206, r, G[6], 1);
    K.disc(0.4, 0.45, 0.207, 0.14, H.mid);
    const [lx, ly] = K.p(0.5, 0.45, 0.208);
    dot(K.c, lx, ly, 1.4, G[0]);
    K.line([0.85, 0, 0.2], [0.85, 0, 0.42], G[6], 2).line([0.85, 0, 0.42], [0.55, 0.38, 0.24], G[6], 2);
  },
} satisfies Record<string, StoryDraw>;
