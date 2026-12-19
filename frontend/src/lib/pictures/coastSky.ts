/**
 * @file coastSky.ts
 * @description How the coast's sky and lamp move, as plain numbers: where the clouds are on their slow drift, when a gull crosses (once early, then every 24 to 36 s), and how the lamp's beam eases toward where it is aimed (the pointer, the slow sweep, or dark). The picture only reads them. Pure.
 *
 * Used by: components/pictures/scenes/coast, components/pictures/Pictures (CoastCanvas).
 */
import { hash } from '@frameer/clay/clay';

/** The first gull sets off this long after the picture mounts, so it comes early in the rest window. */
export const GULL_FIRST_MS = 2000;
/** A gull takes this long to cross. */
export const GULL_CROSS_MS = 7600;
const GULL_GAP_MIN_MS = 24000;
const GULL_GAP_SPAN_MS = 12000;

/** How far across (0 to 1) the gull is at time t, or null while none is flying. Each gap has its own length (24 to 36 s), the same every time. */
export function gullProgress(t: number): number | null {
  let start = GULL_FIRST_MS;
  for (let n = 0; start <= t; n++) {
    if (t < start + GULL_CROSS_MS) return (t - start) / GULL_CROSS_MS;
    start += GULL_CROSS_MS + GULL_GAP_MIN_MS + hash(n + 3) * GULL_GAP_SPAN_MS;
  }
  return null;
}

/** The three clouds: where each starts (a share of the width and of the height), its size (a share of the scale) and its offset along the drift. */
export const CLOUDS = [
  { x: 0.16, y: 0.12, r: 0.34, off: 0 },
  { x: 0.7, y: 0.07, r: 0.28, off: 0.45 },
  { x: 0.42, y: 0.17, r: 0.22, off: 0.8 },
] as const;

/** A cloud's position as a share of the width, drifting once across and a little past in about two minutes. Standing at its place at t 0. */
export function cloudX(i: number, t: number): number {
  const c = CLOUDS[i];
  if (!c) return 0;
  const drift = (t / (110000 + i * 30000) + c.off) % 1;
  return ((c.x + 0.2 + drift * 1.4) % 1.4) - 0.2;
}

/** The lamp's beam: where it points as a vector from the lamp in pixels, and how strong it is (0 dark, 1 lit). */
export interface BeamAim {
  x: number;
  y: number;
  lit: number;
}

/** The time constant of the beam's turn, in ms: it covers most of the way in about three of these. */
export const BEAM_EASE_MS = 240;

/** One step of the beam toward `target`, `dt` ms later. Frame-rate independent, so a slow frame does not jump. */
export function easeBeam(from: BeamAim, target: BeamAim, dt: number): BeamAim {
  const k = 1 - Math.exp(-Math.max(0, Math.min(200, dt)) / BEAM_EASE_MS);
  return { x: from.x + (target.x - from.x) * k, y: from.y + (target.y - from.y) * k, lit: from.lit + (target.lit - from.lit) * k };
}

/** Whether the beam is close enough to its target to stop asking for frames. */
export function beamSettled(from: BeamAim, target: BeamAim, scale: number): boolean {
  return Math.abs(from.x - target.x) < scale * 0.02 && Math.abs(from.y - target.y) < scale * 0.02 && Math.abs(from.lit - target.lit) < 0.02;
}

/** The beam aimed at the pointer (a point in the picture), from the lamp. It does not turn steeply up or down, reaches a little way out at least and no further than 60 % of the width. */
export function pointerAim(pointer: { x: number; y: number }, lamp: { x: number; y: number }, w: number, h: number, scale: number): BeamAim {
  const dx = pointer.x - lamp.x;
  const dy = Math.max(-h * 0.3, Math.min(h * 0.3, pointer.y - lamp.y));
  const len = Math.hypot(dx, dy) || 1;
  const reach = Math.max(scale * 1.4, Math.min(w * 0.6, len));
  return { x: (dx / len) * reach, y: (dy / len) * reach, lit: 1 };
}

/** The beam's slow sweep without a pointer: it turns toward the left and right edges and past the viewer, shortening as it goes. Lit only when `lit`. */
export function sweepAim(t: number, scale: number, lit: boolean): BeamAim {
  const a = (t / 2600) * Math.PI;
  return { x: Math.cos(a) * 3.2 * scale, y: -scale * 0.1, lit: lit ? 1 : 0 };
}
