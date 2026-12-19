/**
 * @file cinema.ts
 * @description The little cinema: five things on one floating slab, no walls, no floor and no window. A small screen on two legs, soft and in the colour of the channel on show, with the projector's beam playing on it and the progress along its foot; a projector whose reels turn while a video plays and whose take-up reel fills with progress; film cans, one for each video in Watch later, in their channel's colour; tickets, one for each new video; and a lamp that turns toward the pointer and is on while paused or after dark.
 * Drawn back to front: slab, screen, cans, tickets, lamp, projector; then the dusk tint, then the lights that stay lit through it (the beam on the screen and the lamp's glow). Under e-ink nothing glows or moves.
 * The screen is the channel's soft tone instead of dark navy, so it does not outweigh the rest.
 *
 * Used by: Pictures (CinemaCanvas).
 */
import { hash, type Clay } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import type { CinemaModel } from '@/lib/pictures/cinema';
import { clayFor } from '../draw';
import type { LhFrame } from '../frame';
import { fitTo, type Outline } from '@frameer/clay/fit';
import { clayHue } from '@frameer/clay/clayHue';
import { circleX, extrude, rect, rounded } from '@frameer/clay/shapes';
import { CINEMA_BEAM_RGB, CINEMA_MOTE, LAMP_TOP } from './colours';
import { aimOf, deskLamp, dusk, ease, face, isLate, slab, type DeskLive } from './vignette';

const Z = 0.14;

/** Where the whole vignette lies on the screen at scale 1 (the slab's corners, the screen's top, and room at the sides for the shadow and the faded edges of the band's canvas, onair.css): the picture is fitted to its box by this, so no part is cut off. */
export const EXTENT: Outline = { x0: -2.2, x1: 2.2, y0: -2.0, y1: 1.12 };

/** The screen: its sides (x), the plane it stands in (y) and its bottom and top (z). */
export const SCREEN = { x0: -0.98, x1: 0.18, y: -0.5, z0: 0.56, z1: 1.2 } as const;
/** The projector's centre. */
export const PROJECTOR = { x: 0.62, y: 0.26 } as const;

export interface CinemaEvents {
  /** When a can was last added to the stack, and when tickets last arrived (`f.now` times). */
  canAt: number;
  ticketAt: number;
}

/** Draws the cinema; returns true while something moves (a drop, the reels, the beam). */
export function drawCinema(ctx: CanvasRenderingContext2D, f: LhFrame, m: CinemaModel, live: DeskLive, ev: CinemaEvents): boolean {
  const still = f.reduced || f.eink;
  const { ox, oy, s } = fitTo(EXTENT, f.w, f.h, 0.04);
  const K = clayFor(ctx, ox, oy, s, f);
  live.hits = [];
  let moving = false;
  slab(K, f);
  screen(K, f, m, live);
  moving = cans(K, f, m, ev, still) || moving;
  moving = tickets(K, f, m, ev, still) || moving;
  const on = (isLate(f) || !m.playing) !== live.lampFlip;
  const glow = deskLamp(K, f, 1.0, -0.5, aimOf(live, f.w, still), on, live.hits);
  const lens = projector(K, f, m, live, still);
  dusk(ctx, f);
  if (m.playing && !f.eink) {
    beam(K, f, lens, still);
    moving = !still || moving;
  }
  glow();
  return moving;
}

/** The screen on its two legs, framed. It shows a soft wash in the channel's colour; a wave and a bright dot while it plays, two bars when paused, a play mark with nothing loaded; and along its foot the progress in coral. */
function screen(K: Clay, f: LhFrame, m: CinemaModel, live: DeskLive): void {
  const G = K.pal.g;
  const { x0, x1, y, z0, z1 } = SCREEN;
  const hue = clayHue(m.hue, K.pal, f.eink);
  for (const x of [x0 + 0.14, x1 - 0.14]) {
    K.shadow(x, y, Z, 0.13, 0.14);
    K.box(x - 0.09, y - 0.05, Z, 0.18, 0.1, 0.03, G[6], { flat: true });
    K.line([x, y, Z + 0.03], [x, y, z0], G[6], Math.max(1.8, K.s * 0.045));
  }
  K.poly(
    [
      [x0 - 0.06, y, z0 - 0.06],
      [x1 + 0.06, y, z0 - 0.06],
      [x1 + 0.06, y, z1 + 0.06],
      [x0 - 0.06, y, z1 + 0.06],
    ],
    G[5],
  );
  const wash = f.eink ? G[1] : hue.soft;
  face(K, [x0, y + 0.004, z1], [x1, y + 0.004, z1], [x0, y + 0.004, z0], 320, 186, (c) => {
    c.fillStyle = wash;
    c.fillRect(0, 0, 320, 186);
    if (!f.eink) {
      // A low hill and a sun: a frame in the channel's colour rather than a dark void.
      c.fillStyle = mix(wash, hue.stroke, 0.18);
      c.beginPath();
      c.moveTo(0, 150);
      c.quadraticCurveTo(90, 96, 190, 138);
      c.quadraticCurveTo(262, 164, 320, 118);
      c.lineTo(320, 186);
      c.lineTo(0, 186);
      c.closePath();
      c.fill();
    }
    const ink = f.eink ? G[6] : mix(hue.stroke, G[0], 0.15);
    if (!m.loaded) {
      c.fillStyle = ink;
      c.beginPath();
      c.moveTo(140, 62);
      c.lineTo(140, 118);
      c.lineTo(188, 90);
      c.closePath();
      c.fill();
    } else if (!m.playing) {
      c.fillStyle = ink;
      c.beginPath();
      c.roundRect(143, 64, 12, 52, 3);
      c.roundRect(167, 64, 12, 52, 3);
      c.fill();
    } else if (!f.eink) {
      const ph = f.reduced ? 0 : f.t / 900;
      c.strokeStyle = ink;
      c.lineWidth = 3;
      c.lineCap = 'round';
      c.beginPath();
      for (let x = 0; x <= 320; x += 4) {
        const yy = 82 + Math.sin(x / 34 + ph) * 28 * Math.cos(x / 120);
        if (x) c.lineTo(x, yy);
        else c.moveTo(x, yy);
      }
      c.stroke();
      const dx = (m.pct * 960) % 320;
      c.fillStyle = G[0];
      c.beginPath();
      c.arc(dx, 82 + Math.sin(dx / 34 + ph) * 28 * Math.cos(dx / 120), 6.5, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = f.eink ? G[3] : mix(wash, G[0], 0.45);
    c.fillRect(0, 174, 320, 12);
    c.fillStyle = K.pal.coral;
    c.fillRect(0, 174, Math.max(3, m.pct * 320), 12);
  });
  const [qx, qy] = K.p((x0 + x1) / 2, y, (z0 + z1) / 2);
  live.hits.push({ kind: 'screen', x: qx, y: qy, r: K.s * 0.7 });
}

/** Film cans in a stack, one per video in Watch later, each in its channel's colour with a lid; the newest drops on when one is added. */
function cans(K: Clay, f: LhFrame, m: CinemaModel, ev: CinemaEvents, still: boolean): boolean {
  if (m.cans.length === 0) return false;
  const G = K.pal.g;
  const [cx, cy] = [-0.82, 0.32];
  let moving = false;
  K.shadow(cx, cy, Z, 0.3, 0.14);
  m.cans.forEach((h, i) => {
    const k = !still && i === m.cans.length - 1 ? ease((f.now - ev.canAt) / 600) : 1;
    if (k < 1) moving = true;
    const x = cx + (hash(i) - 0.5) * 0.05;
    const y = cy + (hash(i * 3) - 0.5) * 0.05;
    const z = Z + i * 0.077 + (1 - k) * 0.5;
    const hue = clayHue(h, K.pal, f.eink);
    K.c.globalAlpha = k;
    K.cyl(x, y, z, 0.27, 0.058, hue.mid, { topFill: mix(hue.mid, G[1], 0.3) });
    K.cyl(x, y, z + 0.058, 0.29, 0.015, mix(G[3], hue.mid, 0.25), { topFill: mix(G[2], hue.mid, 0.12) });
    if (i === m.cans.length - 1) K.disc(x, y, z + 0.073, 0.12, G[0]);
    K.c.globalAlpha = 1;
  });
  return moving;
}

/** New videos: tickets lying slightly turned in a pile, one each, the top one with a coral stub. The latest ones drop in when tickets arrive. */
function tickets(K: Clay, f: LhFrame, m: CinemaModel, ev: CinemaEvents, still: boolean): boolean {
  const n = m.tickets;
  if (n === 0) return false;
  const G = K.pal.g;
  const paper = f.eink ? G[0] : mix(G[0], '#EADFD0', 0.5);
  let moving = false;
  K.shadow(-0.2, 0.42, Z, 0.36, 0.12);
  for (let i = 0; i < n; i++) {
    const k = !still && i >= n - 2 ? ease((f.now - ev.ticketAt) / 700) : 1;
    if (k < 1) moving = true;
    const cx = -0.2 + (hash(i * 5) - 0.5) * 0.06;
    const cy = 0.3 + (hash(i * 7) - 0.5) * 0.06;
    const a = (hash(i * 9) - 0.5) * 0.5;
    const z = Z + i * 0.022 + (1 - k) * 0.5;
    const top = i === n - 1;
    K.c.globalAlpha = k;
    extrude(K, rect(cx, cy, 0.22, 0.12, a), z, 0.02, paper);
    // The perforation between the ticket and its stub.
    const sx = Math.cos(a);
    const sy = Math.sin(a);
    const [ax, ay] = [cx + sx * 0.1 - sy * -0.12, cy + sy * 0.1 + sx * -0.12];
    const [bx, by] = [cx + sx * 0.1 - sy * 0.12, cy + sy * 0.1 + sx * 0.12];
    K.line([ax, ay, z + 0.021], [bx, by, z + 0.021], G[3], 0.9);
    if (top) {
      const [px, py] = [cx + sx * 0.16, cy + sy * 0.16];
      K.disc(px, py, z + 0.021, 0.034, K.pal.coral);
    }
    K.c.globalAlpha = 1;
  }
  return moving;
}

/** The projector: a rounded body on feet, a lens barrel toward the screen, and two reels on arms. The supply reel empties and the take-up reel fills as the video goes on; they turn while it plays. Returns where the lens is on the canvas. */
function projector(K: Clay, f: LhFrame, m: CinemaModel, live: DeskLive, still: boolean): [number, number] {
  const G = K.pal.g;
  const { x: px, y: py } = PROJECTOR;
  const body = f.eink ? G[5] : mix(G[5], clayHue('brown', K.pal, false).stroke, 0.22);
  K.shadow(px, py, Z, 0.42, 0.16);
  for (const fx of [px - 0.2, px + 0.2]) for (const fy of [py - 0.15, py + 0.15]) K.cyl(fx, fy, Z, 0.04, 0.03, G[7]);
  extrude(K, rounded(px, py, 0.27, 0.22, 0.07), Z + 0.03, 0.27, body);
  extrude(K, rounded(px, py, 0.25, 0.2, 0.06), Z + 0.3, 0.03, mix(body, G[1], 0.28));
  // The lens barrel points at the screen; it glows while a video plays.
  const lx = px - 0.4;
  const ly = py - 0.05;
  const lz = Z + 0.19;
  const lit = m.playing && !f.eink;
  K.line([px - 0.26, py - 0.04, lz], [lx, ly, lz], G[7], Math.max(3, K.s * 0.12));
  K.sphere(lx, ly, lz, 0.055, lit ? LAMP_TOP : G[3]);
  // Reels on arms.
  const hubZ = Z + 0.72;
  const spin = still || !m.playing ? 0 : f.t / 300;
  const supply = 0.095 + 0.065 * (1 - m.pct);
  const takeup = 0.095 + 0.065 * m.pct;
  for (const reel of [
    { y: py - 0.17, r: supply },
    { y: py + 0.17, r: takeup },
  ]) {
    K.line([px, reel.y, Z + 0.32], [px, reel.y, hubZ], G[7], Math.max(1.6, K.s * 0.035));
    circleX(K, px + 0.03, reel.y, hubZ, reel.r, G[7]);
    circleX(K, px, reel.y, hubZ, reel.r, G[5]);
    for (let i = 0; i < 3; i++) {
      const q = spin + i * 2.09;
      K.line([px, reel.y, hubZ], [px, reel.y + Math.cos(q) * reel.r * 0.8, hubZ + Math.sin(q) * reel.r * 0.8], G[7], 1);
    }
    K.sphere(px + 0.002, reel.y, hubZ, 0.022, G[6]);
  }
  const [bx, by] = K.p(px, py, Z + 0.15);
  live.hits.push({ kind: 'screen', x: bx, y: by, r: K.s * 0.34 });
  return K.p(lx, ly, lz);
}

/** The projector's beam: a soft wedge from the lens to the screen's corners and a few motes in it. Drawn after the dusk tint, so it stays lit. */
function beam(K: Clay, f: LhFrame, lens: [number, number], still: boolean): void {
  const c = K.c;
  const { x0, x1, y, z0, z1 } = SCREEN;
  const q: [number, number][] = [K.p(x0, y, z1), K.p(x1, y, z1), K.p(x1, y, z0), K.p(x0, y, z0)];
  const [lx, ly] = lens;
  const [mx, my] = K.p((x0 + x1) / 2, y, (z0 + z1) / 2);
  c.save();
  c.globalCompositeOperation = K.pal.dark ? 'screen' : 'source-over';
  // The wedge thins toward the screen; the light then pools on the middle of the face (a radial glow clipped to the face), so the bright part lands there and not by the lens.
  const g = c.createLinearGradient(lx, ly, mx, my);
  g.addColorStop(0, `rgba(${CINEMA_BEAM_RGB},${K.pal.dark ? 0.26 : 0.34})`);
  g.addColorStop(1, `rgba(${CINEMA_BEAM_RGB},0.1)`);
  c.fillStyle = g;
  c.beginPath();
  // The hull of the lens and the face's corners, so the wedge covers the whole face (the corners in order would fold over themselves).
  hull([lens, ...q]).forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
  c.closePath();
  c.fill();
  const reach = Math.max(...q.map((p) => Math.hypot(p[0] - mx, p[1] - my)));
  const pool = c.createRadialGradient(mx, my, 0, mx, my, reach);
  pool.addColorStop(0, `rgba(${CINEMA_BEAM_RGB},${K.pal.dark ? 0.34 : 0.4})`);
  pool.addColorStop(1, `rgba(${CINEMA_BEAM_RGB},0)`);
  c.save();
  c.beginPath();
  q.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
  c.closePath();
  c.clip();
  c.fillStyle = pool;
  c.fillRect(mx - reach, my - reach, reach * 2, reach * 2);
  c.restore();
  c.fillStyle = CINEMA_MOTE;
  for (let i = 0; i < 5; i++) {
    const k = still ? i / 5 : (f.t / 5000 + i / 5) % 1;
    const t = q[i % 4] ?? lens;
    c.globalAlpha = Math.sin(k * Math.PI) * 0.6;
    c.beginPath();
    c.arc(lx + (t[0] - lx) * k + Math.sin(i * 3 + k * 4) * 3, ly + (t[1] - ly) * k, 1.1, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

/** The convex hull of some points (Andrew's monotone chain). */
function hull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const pt of list) {
      while (out.length >= 2 && cross(out[out.length - 2] as [number, number], out[out.length - 1] as [number, number], pt) <= 0) out.pop();
      out.push(pt);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half([...p].reverse())];
}
