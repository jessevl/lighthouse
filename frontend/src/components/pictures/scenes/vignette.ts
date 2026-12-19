/**
 * @file vignette.ts
 * @description What the section vignettes share: a floating clay slab with a soft contact shadow and no walls or floor, a window standing free behind it with the harbour at this hour (the sky, the sea, a far lighthouse lit after dark or while feeds are fetched, a boat, a gull), a desk lamp whose head turns toward the pointer, and the dusk tint. Everything is drawn back to front by the scene that uses them. Under e-ink the view is two flat greys and nothing glows or moves.
 *
 * Used by: scenes/bookDesk, scenes/radioDesk.
 */
import { hash, material, sunAt, type Clay, type ClayPalette, type Point3 } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import { dot, dusk as frameerDusk, type Late } from '@frameer/clay/draw';
import { softGlow } from '../draw';
import type { LhFrame } from '../frame';
import { clayHue } from '@frameer/clay/clayHue';
import { LAMP_TOP, WINDOW_CLOUD, WINDOW_GLINT, WINDOW_LAMP_RGB, WINDOW_SEA, WINDOW_SKY, WINDOW_STAR, WINDOW_SUN, WINDOW_TOWER } from './colours';

/** A part of the picture you can press, in the picture's own pixels. */
export interface Hit {
  kind: 'lamp' | 'book' | 'radio' | 'screen';
  x: number;
  y: number;
  r: number;
}

/** What a desk keeps between frames: where the pointer is, how far the lamp has turned, which spines tip, and what can be pressed. */
export interface DeskLive {
  pointer: { x: number; y: number } | null;
  aim: number;
  tips: Record<number, number>;
  hits: Hit[];
  lampFlip: boolean;
}

export const newDeskLive = (): DeskLive => ({ pointer: null, aim: 0, tips: {}, hits: [], lampFlip: false });

const clamp = (v: number, a = 0, b = 1): number => Math.max(a, Math.min(b, v));
export const ease = (f: number): number => 1 - Math.pow(1 - clamp(f), 3);
const lerp = (a: number, b: number, f: number): number => a + (b - a) * f;

/** Whether it is evening or night. */
export const isLate = (f: LhFrame): boolean => f.phase === 'evening' || f.phase === 'night';

/** Draws on a rectangle of a standing face as if it were flat: a W by H space mapped onto it (top left, top right, bottom left). */
export function face(K: Clay, a: Point3, b: Point3, d: Point3, W: number, H: number, fn: (c: CanvasRenderingContext2D, W: number, H: number) => void): void {
  const c = K.c;
  const [ax, ay] = K.p(...a);
  const [bx, by] = K.p(...b);
  const [dx, dy] = K.p(...d);
  c.save();
  c.transform((bx - ax) / W, (by - ay) / W, (dx - ax) / H, (dy - ay) / H, ax, ay);
  c.beginPath();
  c.rect(0, 0, W, H);
  c.clip();
  fn(c, W, H);
  c.restore();
}

/** The harbour seen through the window: the hour's sky, the sea, the lighthouse far off (lit after dark or while feeds are fetched), a boat, and now and then a gull. */
function view(c: CanvasRenderingContext2D, W: number, H: number, f: LhFrame, fetching: boolean): void {
  const G = f.pal.g;
  const still = f.reduced || f.eink;
  const t = f.t;
  if (f.eink) {
    c.fillStyle = G[1];
    c.fillRect(0, 0, W, H);
    c.fillStyle = G[3];
    c.fillRect(0, H * 0.64, W, H);
    return;
  }
  const ph = f.phase;
  const sky = WINDOW_SKY[ph];
  const g = c.createLinearGradient(0, 0, 0, H * 0.64);
  g.addColorStop(0, sky[0]);
  g.addColorStop(1, sky[1]);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  if (ph === 'night') {
    for (let i = 0; i < 9; i++) {
      c.globalAlpha = still ? 0.8 : 0.4 + 0.6 * Math.abs(Math.sin(t / 900 + i * 1.7));
      dot(c, W * hash(i * 3.3), H * 0.5 * hash(i * 7.1), 0.9, WINDOW_STAR);
      c.globalAlpha = 1;
    }
  } else {
    const now = new Date();
    const S = sunAt(now.getHours() + now.getMinutes() / 60);
    dot(c, W * lerp(0.1, 0.9, S.f), H * (0.5 - S.elev * 0.32), W * 0.07, ph === 'day' ? WINDOW_SUN.day : WINDOW_SUN.low);
    for (let i = 0; i < 2; i++) {
      const x = ((((still ? 0.3 : t / (60000 + i * 25000)) + i * 0.55) % 1.3) - 0.15) * W;
      const y = H * (0.14 + i * 0.16);
      c.fillStyle = ph === 'evening' ? WINDOW_CLOUD.evening : WINDOW_CLOUD.other;
      for (const [u, v, r] of [[0, 0, 7], [-7, 2, 5], [7, 2, 5.5]] as const) {
        c.beginPath();
        c.ellipse(x + (u * W) / 100, y + (v * H) / 100, (r * W) / 100, (r * 0.7 * H) / 100, 0, 0, Math.PI * 2);
        c.fill();
      }
    }
  }
  c.fillStyle = WINDOW_SEA[ph];
  c.fillRect(0, H * 0.64, W, H);
  c.fillStyle = WINDOW_GLINT;
  for (let i = 0; i < 4; i++) c.fillRect((((still ? 0.3 : t / 40000) + i * 0.27) % 1) * W, H * (0.72 + i * 0.06), W * 0.08, 0.6);
  // The lighthouse on its point, far off.
  const lx = W * 0.18;
  const base = H * 0.64;
  const on = isLate(f) || fetching;
  const T = WINDOW_TOWER;
  c.fillStyle = f.pal.dark || ph === 'night' ? T.stoneDark : T.stone;
  c.fillRect(lx - W * 0.06, base - H * 0.03, W * 0.12, H * 0.04);
  for (let i = 0; i < 4; i++) {
    c.fillStyle = i % 2 ? (ph === 'night' ? T.redNight : T.red) : ph === 'night' ? T.whiteNight : T.white;
    c.fillRect(lx - W * (0.022 - i * 0.002), base - H * (0.06 + i * 0.06), W * (0.044 - i * 0.004), H * 0.06);
  }
  const ly = base - H * 0.3;
  if (on) softGlow(c, lx, ly, W * 0.16, Infinity, Infinity, WINDOW_LAMP_RGB, 0.75);
  dot(c, lx, ly, W * 0.016, on ? LAMP_TOP : T.hull);
  // A boat out on the water, and a gull.
  const bx = W * (0.55 + 0.25 * Math.sin(still ? 0.3 : t / 23000));
  const by = H * 0.78;
  c.fillStyle = ph === 'night' ? T.whiteNight : T.white;
  c.beginPath();
  c.moveTo(bx, by - H * 0.13);
  c.lineTo(bx, by - H * 0.01);
  c.lineTo(bx + W * 0.07, by - H * 0.01);
  c.closePath();
  c.fill();
  c.fillStyle = T.hull;
  c.fillRect(bx - W * 0.04, by - H * 0.01, W * 0.12, H * 0.025);
  if (!still && ph !== 'night') {
    const k = ((t + 4000) % 17000) / 6000;
    if (k > 0 && k < 1) {
      const gx = -5 + k * (W + 10);
      const gy = H * 0.28;
      c.strokeStyle = T.gull;
      c.lineWidth = 0.9;
      c.beginPath();
      c.moveTo(gx - 3, gy - Math.sin(t / 140));
      c.quadraticCurveTo(gx - 1.4, gy - 2, gx, gy);
      c.quadraticCurveTo(gx + 1.4, gy - 2, gx + 3, gy - Math.sin(t / 140));
      c.stroke();
    }
  }
}

/** Lighthouse's night tint is a little lighter than Frameer's default (the coast's `nightTint` is the same). */
const NIGHT_ALPHA = { light: 0.32, dark: 0.25 };

/** Evening and night: what is drawn so far dims, except where a lamp, flame or beam lights it afterwards (Frameer's dusk). */
export function dusk(c: CanvasRenderingContext2D, f: LhFrame): void {
  if (f.eink || !isLate(f)) return;
  frameerDusk(c, f.phase as Late, f.pal.dark, { nightAlpha: NIGHT_ALPHA });
}

/** The wood of a case or a desk: the clay grey pulled toward brown (plain grey under e-ink). */
export const woodOf = (pal: ClayPalette, eink: boolean): string => (eink ? pal.g[5] : mix(pal.g[5], clayHue('brown', pal, false).stroke, 0.32));

/** The one slab everything stands on: a soft contact shadow, the top, and the faint lines of boards. */
export function slab(K: Clay, f: LhFrame): void {
  const G = K.pal.g;
  const top = f.eink ? G[3] : mix(G[3], clayHue('brown', K.pal, false).stroke, 0.2);
  K.shadow(0, 0, 0, 1.9, 0.12);
  K.box(-1.25, -0.8, 0, 2.5, 1.6, 0.14, top);
  for (const y of [-0.42, 0.02, 0.46]) K.line([-1.2, y, 0.141], [1.2, y + 0.03, 0.141], mix(top, G[5], 0.3), 0.6);
}

/** A window standing free behind the slab: the harbour at this hour, no wall around it. */
export function floatingWindow(K: Clay, f: LhFrame, fetching: boolean): void {
  const G = K.pal.g;
  const frame = material(G[3], K.pal).t;
  const y = -0.98;
  const [x0, x1, z0, z1] = [-1.2, -0.2, 0.62, 1.82] as const;
  K.poly([[x0 - 0.06, y, z0 - 0.06], [x1 + 0.06, y, z0 - 0.06], [x1 + 0.06, y, z1 + 0.06], [x0 - 0.06, y, z1 + 0.06]], frame);
  face(K, [x0, y + 0.004, z1], [x1, y + 0.004, z1], [x0, y + 0.004, z0], 100, 120, (c, W, H) => view(c, W, H, f, fetching));
  const bar = Math.max(1.4, K.s * 0.035);
  K.line([(x0 + x1) / 2, y + 0.006, z0], [(x0 + x1) / 2, y + 0.006, z1], frame, bar).line([x0, y + 0.006, (z0 + z1) / 2], [x1, y + 0.006, (z0 + z1) / 2], frame, bar);
  K.box(x0 - 0.1, y - 0.02, z0 - 0.1, x1 - x0 + 0.2, 0.12, 0.05, G[2]);
}

/** How far the lamp's head has turned (-1 to 1): toward the pointer, eased; still frames rest it. */
export function aimOf(live: DeskLive, w: number, still: boolean): number {
  const a = live.pointer ? clamp((live.pointer.x / w - 0.5) * 2.4, -1, 1) : 0;
  live.aim = still ? a : live.aim + (a - live.aim) * 0.15;
  return live.aim;
}

/** A small desk lamp whose head turns toward the pointer; on in the evening and at night, or after a press. Returns the glow to draw once the dusk tint is on. */
export function deskLamp(K: Clay, f: LhFrame, x: number, y: number, aim: number, on: boolean, hits: Hit[]): () => void {
  const G = K.pal.g;
  const c = K.c;
  const s = K.s;
  K.shadow(x, y, 0.14, 0.22, 0.14);
  K.cyl(x, y, 0.14, 0.13, 0.04, G[6]);
  K.line([x, y, 0.18], [x - 0.05, y + 0.02, 0.78], G[6], Math.max(1.6, s * 0.04));
  const [hx, hy] = K.p(x - 0.05, y + 0.02, 0.8);
  const r = 0.17 * s;
  c.save();
  c.translate(hx, hy);
  c.rotate(-0.5 + aim * 0.55);
  c.beginPath();
  c.moveTo(-r * 0.25, -r * 0.3);
  c.lineTo(r * 0.25, -r * 0.3);
  c.lineTo(r * 0.75, r * 0.45);
  c.lineTo(-r * 0.75, r * 0.45);
  c.closePath();
  c.fillStyle = material(G[2], K.pal).l;
  c.fill();
  c.beginPath();
  c.ellipse(0, r * 0.45, r * 0.75, r * 0.2, 0, 0, Math.PI * 2);
  c.fillStyle = on && !f.eink ? LAMP_TOP : G[4];
  c.fill();
  c.restore();
  hits.push({ kind: 'lamp', x: hx, y: hy, r: r * 1.6 });
  return () => {
    if (!on || f.eink) return;
    const [gx, gy] = K.p(x - 0.35 + aim * 0.35, y - 0.1, 0.14);
    c.save();
    c.globalCompositeOperation = 'source-atop';
    softGlow(c, gx, gy, 1.0 * s, f.w, f.h, K.pal.warm, K.pal.dark ? 0.26 : 0.2);
    c.restore();
  };
}
