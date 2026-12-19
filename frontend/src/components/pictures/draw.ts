/**
 * @file draw.ts
 * @description Small drawing helpers the clay scenes share on top of Frameer's (`@frameer/clay/draw`: the dot, the candle flame, the steam, the shadowless clay): a scene's clay from its frame, a soft round glow and the lighthouse. The lighthouse is one drawing for every place it stands (the sync mark, the error screen, the window views), lit or unlit, with an optional beam. Under e-ink it is drawn flat: no glow, no beam, grey lamp.
 *
 * Used by: scenes/*.
 */
import type { Clay } from '@frameer/clay/clay';
import { clayFor as frameerClayFor } from '@frameer/clay/draw';
import type { LhFrame } from './frame';
import { LAMP_EDGE, LAMP_TOP, beamDark, beamLight } from './scenes/colours';

/** The drawing surface of a scene at an origin and scale: Frameer's clay, or its shadowless form on e-ink. */
export const clayFor = (ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number, f: LhFrame): Clay => frameerClayFor(ctx, ox, oy, s, f.pal, f.eink);

export interface LighthouseOptions {
  lit?: boolean;
  /** Beam strength, 0 to 1. */
  beam?: number;
  /** The beam's turn, in radians. */
  angle?: number;
  /** A glow around the lamp when lit (default on). */
  glow?: boolean;
  eink?: boolean;
}

/** The lighthouse standing on (0, 0, 0): six stripes, a door, a gallery, a lantern and a cap. */
export function lighthouse(K: Clay, o: LighthouseOptions = {}): void {
  const P = K.pal;
  const G = P.g;
  const c = K.c;
  const s = K.s;
  for (let i = 0; i < 6; i++) K.cyl(0, 0, i * 0.42, 0.42 - i * 0.035, 0.42, i % 2 ? G[3] : G[0]);
  const [dx, dy] = K.p(0, 0.38, 0);
  c.fillStyle = G[6];
  c.beginPath();
  c.roundRect(dx - 0.08 * s, dy - 0.38 * s, 0.16 * s, 0.34 * s, [0.08 * s, 0.08 * s, 0, 0]);
  c.fill();
  K.cyl(0, 0, 2.52, 0.32, 0.06, G[6]);
  K.ring(0, 0, 2.62, 0.3, G[6], 1);
  const lit = o.lit === true;
  if (lit && o.glow !== false && !o.eink) K.glow(0, 0, 2.8, 1.6 * s, P.warm, 0.35);
  const lamp = lit
    ? { t: LAMP_TOP, l: o.eink ? G[2] : P.coralLight, r: o.eink ? G[4] : P.coral, e: LAMP_EDGE }
    : { t: G[2], l: G[3], r: G[4], e: G[1] };
  K.cyl(0, 0, 2.58, 0.2, 0.34, lamp);
  K.sphere(0, 0, 3.0, 0.2, G[6]);
  const beam = o.beam ?? 0;
  if (beam > 0.01 && !o.eink) {
    const [lx, ly] = K.p(0, 0, 2.76);
    const len = Math.cos(o.angle ?? 0) * 5 * s;
    c.save();
    c.globalCompositeOperation = P.dark ? 'screen' : 'multiply';
    c.beginPath();
    c.moveTo(lx, ly);
    c.lineTo(lx + len, ly - 0.55 * s);
    c.lineTo(lx + len, ly + 0.4 * s);
    c.closePath();
    c.fillStyle = P.dark ? beamDark(beam) : beamLight(beam);
    c.fill();
    c.restore();
  }
}

/**
 * A round glow that always fades to nothing before the canvas edge: its radius is cut down to the room there is around (cx, cy), the gradient eases out in a few stops (a straight ramp shows its rim), and the fill is clipped to the circle so no square corner can show.
 * Kit.glow fills a square and a glow near the top of the frame was cut flat by the canvas edge.
 */
export function softGlow(c: CanvasRenderingContext2D, cx: number, cy: number, R: number, w: number, h: number, rgb: string, alpha: number): void {
  const r = Math.min(R, cx, w - cx, cy, h - cy);
  if (r < 2) return;
  const g = c.createRadialGradient(cx, cy, 0, cx, cy, r);
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    g.addColorStop(t, `rgba(${rgb},${alpha * (1 - t) * (1 - t)})`);
  }
  c.save();
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.clip();
  c.fillStyle = g;
  c.fillRect(cx - r, cy - r, r * 2, r * 2);
  c.restore();
}
