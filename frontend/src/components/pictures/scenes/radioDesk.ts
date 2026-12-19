/**
 * @file radioDesk.ts
 * @description The radio desk: five things on one floating slab, no walls and no floor. A valve radio whose dial and valves glow while an episode plays, with a coral needle at the episode's place; the Up next cassettes standing in a row in the colour of their shows, the next one first, a white label on the ones saved on this device, and the one under the pointer lifting; the new-episode letters on the left, with a coral seal while any wait; a steaming cup; and a free-standing window with the harbour at this hour.
 * Drawn back to front: window, slab, radio (and its sound while it plays), letters, cup, cassettes; then the dusk tint, then the lights that stay lit through it (the radio's glow). Under e-ink nothing glows, steams or moves.
 *
 * Used by: Pictures (RadioDeskCanvas).
 */
import { hash, material, type Clay } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import type { HueName } from '@frameer/lib/hues';
import { MAX_TAPES, type RadioDeskModel } from '@/lib/pictures/radioDesk';
import { steam } from '@frameer/clay/draw';
import { clayFor, softGlow } from '../draw';
import type { LhFrame } from '../frame';
import { fitTo, type Outline } from '@frameer/clay/fit';
import { clayHue } from '@frameer/clay/clayHue';
import { extrude, rect, rounded } from '@frameer/clay/shapes';
import { COFFEE, LAMP_TOP, PAGE_CREAM, RADIO_GLOW_RGB } from './colours';
import { dusk, ease, face, floatingWindow, slab, type DeskLive } from './vignette';

const Z = 0.14;

/** Where the whole vignette lies on the screen at scale 1 (the slab's corners, the window's top and sill, a little for the shadow): the picture is fitted to its box by this, so no part is cut off. */
export const EXTENT: Outline = { x0: -1.85, x1: 1.85, y0: -3.12, y1: 1.12 };

/** The radio: its footprint (x, y, width, depth), height and the radius of its corners. */
export const RADIO = { x: -0.05, y: -0.72, w: 1.1, d: 0.42, h: 0.62, r: 0.08 } as const;
/** The cassettes: the first one's x, the spacing, one's width, depth and height, the y they stand at and how high one lifts. */
export const TAPE = { x: 0.26, step: 0.16, w: 0.13, d: 0.06, h: 0.32, y: 0.38, lift: 0.07 } as const;

export interface RadioEvents {
  /** When a new front cassette slid in, and when letters last arrived (`f.now` times). */
  tapeAt: number;
  letterAt: number;
}

const hueMid = (name: HueName, f: LhFrame): string => clayHue(name, f.pal, f.eink).mid;

/** Draws the desk; returns true while something moves (a lift, a slide, a letter dropping, the sound). */
export function drawRadioDesk(ctx: CanvasRenderingContext2D, f: LhFrame, m: RadioDeskModel, live: DeskLive, ev: RadioEvents): boolean {
  const still = f.reduced || f.eink;
  const { ox, oy, s } = fitTo(EXTENT, f.w, f.h, 0.04);
  const K = clayFor(ctx, ox, oy, s, f);
  live.hits = [];
  let moving = false;
  floatingWindow(K, f, false);
  slab(K, f);
  radio(K, f, m, live);
  if (m.playing && !still) {
    sound(K, f);
    moving = true;
  }
  moving = letters(K, f, m.letters, ev, still) || moving;
  cup(K, f, -0.3, 0.42);
  moving = tapes(K, f, m, live, ev, still) || moving;
  dusk(ctx, f);
  if (m.playing && !f.eink) {
    const [gx, gy] = K.p(RADIO.x + RADIO.w * 0.62, RADIO.y + RADIO.d, Z + RADIO.h * 0.62);
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    softGlow(ctx, gx, gy, 0.9 * K.s, f.w, f.h, RADIO_GLOW_RGB, f.pal.dark ? 0.26 : 0.2);
    ctx.restore();
  }
  return moving;
}

/** The valve radio: a rounded cabinet with a cap, a speaker grille, a dial with the coral needle, two knobs and two valves on top. */
function radio(K: Clay, f: LhFrame, m: RadioDeskModel, live: DeskLive): void {
  const G = K.pal.g;
  const { x, y, w, d, h, r } = RADIO;
  const body = f.eink ? G[5] : mix(G[5], clayHue('brown', K.pal, false).stroke, 0.3);
  const cx = x + w / 2;
  const cy = y + d / 2;
  const on = m.playing && !f.eink;
  K.shadow(cx, cy, Z, 0.75, 0.16);
  for (const fx of [x + 0.14, x + w - 0.14]) for (const fy of [y + 0.1, y + d - 0.1]) K.cyl(fx, fy, Z, 0.045, 0.03, G[7]);
  extrude(K, rounded(cx, cy, w / 2, d / 2, r), Z + 0.03, h - 0.03, body);
  extrude(K, rounded(cx, cy, w / 2 - 0.02, d / 2 - 0.02, r - 0.01), Z + h, 0.05, mix(body, G[1], 0.28));
  // The front: a speaker on the left, the dial and two knobs on the right, drawn on the flat part of the front.
  const fy = y + d + 0.004;
  const [fx0, fx1] = [x + r + 0.02, x + w - r - 0.02];
  face(K, [fx0, fy, Z + h - 0.06], [fx1, fy, Z + h - 0.06], [fx0, fy, Z + 0.09], 300, 166, (c, W, H) => {
    c.fillStyle = G[6];
    c.beginPath();
    c.roundRect(8, 8, 118, H - 16, 16);
    c.fill();
    c.strokeStyle = G[5];
    c.lineWidth = 2.5;
    for (let i = 0; i < 9; i++) {
      c.beginPath();
      c.moveTo(20, 24 + i * 14);
      c.lineTo(114, 24 + i * 14);
      c.stroke();
    }
    c.save();
    c.beginPath();
    c.roundRect(142, 14, 150, 66, 9);
    c.fillStyle = on ? LAMP_TOP : G[2];
    c.fill();
    c.clip();
    if (on) softGlow(c, 217, 47, 90, W, H, RADIO_GLOW_RGB, 0.6);
    c.fillStyle = G[5];
    for (let i = 0; i <= 10; i++) c.fillRect(150 + i * 13.2, 24, 1.8, i % 5 ? 8 : 15);
    c.fillStyle = K.pal.coral;
    c.fillRect(150 + m.pct * 132 - 1.8, 20, 3.6, 54);
    c.restore();
    for (const kx of [176, 262]) {
      c.fillStyle = G[7];
      c.beginPath();
      c.arc(kx, 124, 19, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = G[4];
      c.beginPath();
      c.arc(kx, 124, 11, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = G[1];
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(kx, 124);
      c.lineTo(kx, 114);
      c.stroke();
    }
  });
  // Two valves on the cap: glass that warms while it plays.
  const glass = on ? mix(G[2], LAMP_TOP, 0.85) : G[1];
  for (const vx of [x + 0.2, x + 0.38]) {
    const vy = y + 0.16;
    const vz = Z + h + 0.05;
    K.cyl(vx, vy, vz, 0.06, 0.025, G[7]);
    K.cyl(vx, vy, vz + 0.025, 0.04, 0.11, glass);
    K.sphere(vx, vy, vz + 0.135, 0.04, glass);
  }
  const [qx, qy] = K.p(cx, y + d, Z + h / 2);
  live.hits.push({ kind: 'radio', x: qx, y: qy, r: K.s * 0.62 });
}

/** The sound while it plays: three arcs that widen from the speaker and fade. */
function sound(K: Clay, f: LhFrame): void {
  const c = K.c;
  const [sx, sy] = K.p(RADIO.x + 0.2, RADIO.y + RADIO.d, Z + 0.34);
  c.save();
  c.strokeStyle = K.pal.g[4];
  c.lineWidth = Math.max(1, K.s * 0.028);
  c.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const p = (f.t / 1500 + i / 3) % 1;
    c.globalAlpha = (1 - p) * 0.55;
    c.beginPath();
    c.arc(sx, sy, K.s * (0.22 + p * 0.45), Math.PI * 0.62, Math.PI * 1.02);
    c.stroke();
  }
  c.restore();
}

/** New episodes: envelopes lying slightly turned in a pile, the top one cream with a coral seal. The latest two drop in when letters arrive. */
function letters(K: Clay, f: LhFrame, n: number, ev: RadioEvents, still: boolean): boolean {
  if (n <= 0) return false;
  const G = K.pal.g;
  const c = K.c;
  const paper = f.eink ? G[0] : mix(G[0], PAGE_CREAM, 0.35);
  let moving = false;
  K.shadow(-0.95, -0.08, Z, 0.4, 0.12);
  for (let i = 0; i < n; i++) {
    const k = !still && i >= n - 2 ? ease((f.now - ev.letterAt) / 700) : 1;
    if (k < 1) moving = true;
    const cx = -0.95 + (hash(i * 2.1) - 0.5) * 0.08;
    const cy = -0.08 + (hash(i * 4.3) - 0.5) * 0.1;
    const a = (hash(i * 7.7) - 0.5) * 0.5;
    const z = Z + i * 0.022 + (1 - k) * 0.5;
    const top = i === n - 1;
    c.globalAlpha = k;
    extrude(K, rect(cx, cy, 0.21, 0.14, a), z, 0.018, top ? mix(paper, PAGE_CREAM, 0.4) : mix(G[0], G[1], 0.3));
    // The flap: two lines from the far corners to the middle, and on the top letter a coral seal there.
    const [c0, c1] = rect(cx, cy, 0.21, 0.14, a);
    if (c0 && c1) K.line([c0[0], c0[1], z + 0.019], [cx, cy, z + 0.019], G[3], 0.8).line([cx, cy, z + 0.019], [c1[0], c1[1], z + 0.019], G[3], 0.8);
    if (top) K.disc(cx, cy, z + 0.02, 0.032, K.pal.coral);
    c.globalAlpha = 1;
  }
  return moving;
}

/** A cup on its saucer: a rim, coffee, a handle on the right and, while the picture is awake, two wisps of steam. */
function cup(K: Clay, f: LhFrame, x: number, y: number): void {
  const G = K.pal.g;
  const c = K.c;
  const s = K.s;
  const h = 0.15;
  const z = Z + 0.014;
  K.shadow(x, y, Z, 0.22, 0.14);
  K.cyl(x, y, Z, 0.17, 0.014, G[1]);
  const [hx, hy] = K.p(x + 0.08, y + 0.08, z + h * 0.55);
  c.save();
  c.strokeStyle = G[0];
  c.lineWidth = Math.max(2, s * 0.035);
  c.lineCap = 'round';
  c.beginPath();
  c.ellipse(hx + s * 0.03, hy, s * 0.06, s * 0.055, 0, -Math.PI / 2, Math.PI / 2);
  c.stroke();
  c.restore();
  K.cyl(x, y, z, 0.1, h, G[0], { topFill: mix(G[0], G[2], 0.4) });
  K.disc(x, y, z + h, 0.082, f.eink ? G[6] : mix(COFFEE, G[2], 0.25));
  if (!f.eink) steam(K, x, y, z + h + 0.03, f.t, { hideWhenStill: true });
}

/** The Up next cassettes in a row, the next one first. Each stands on a short end with a label (white when saved on this device), two reels and the tape guide at its foot. The one under the pointer lifts. */
function tapes(K: Clay, f: LhFrame, m: RadioDeskModel, live: DeskLive, ev: RadioEvents, still: boolean): boolean {
  const G = K.pal.g;
  const lifts = live.tips;
  let near = -1;
  let best = K.s * 0.3;
  if (live.pointer) {
    for (let i = 0; i < Math.min(m.tapes.length, MAX_TAPES); i++) {
      const [px, py] = K.p(TAPE.x + i * TAPE.step + TAPE.w / 2, TAPE.y + TAPE.d, Z + TAPE.h / 2);
      const dd = Math.hypot(px - live.pointer.x, py - live.pointer.y);
      if (dd < best) {
        best = dd;
        near = i;
      }
    }
  }
  for (const k of Object.keys(lifts)) {
    const i = Number(k);
    lifts[i] = still ? 0 : (lifts[i] ?? 0) * 0.8;
    if ((lifts[i] ?? 0) < 0.003) delete lifts[i];
  }
  if (near >= 0) lifts[near] = still ? 1 : Math.min(1, (lifts[near] ?? 0) * 0.8 + 0.3);
  let moving = Object.keys(lifts).length > 0;
  m.tapes.forEach((t, i) => {
    const slide = i === 0 && !still ? ease((f.now - ev.tapeAt) / 700) : 1;
    if (slide < 1) moving = true;
    const x = TAPE.x + i * TAPE.step + (1 - slide) * 0.16;
    const z = Z + (lifts[i] ?? 0) * TAPE.lift;
    K.shadow(x + TAPE.w / 2, TAPE.y + TAPE.d / 2, Z, 0.13, 0.1);
    K.box(x, TAPE.y, z, TAPE.w, TAPE.d, TAPE.h, material(hueMid(t.hue, f), K.pal), { flat: true });
    const fy = TAPE.y + TAPE.d + 0.004;
    face(K, [x, fy, z + TAPE.h], [x + TAPE.w, fy, z + TAPE.h], [x, fy, z], 100, 250, (c) => {
      c.fillStyle = t.downloaded ? G[0] : mix(G[2], G[3], 0.5);
      c.beginPath();
      c.roundRect(9, 22, 82, 118, 9);
      c.fill();
      c.strokeStyle = G[4];
      c.lineWidth = 3;
      for (const ly of [48, 62]) {
        c.beginPath();
        c.moveTo(20, ly);
        c.lineTo(80, ly);
        c.stroke();
      }
      for (const rx of [33, 67]) {
        c.fillStyle = G[6];
        c.beginPath();
        c.arc(rx, 108, 13, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = G[1];
        c.beginPath();
        c.arc(rx, 108, 5.5, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = G[6];
      c.beginPath();
      c.moveTo(16, 176);
      c.lineTo(84, 176);
      c.lineTo(74, 232);
      c.lineTo(26, 232);
      c.closePath();
      c.fill();
      c.fillStyle = G[1];
      for (const hx of [36, 64]) {
        c.beginPath();
        c.arc(hx, 204, 5, 0, Math.PI * 2);
        c.fill();
      }
    });
  });
  return moving;
}
