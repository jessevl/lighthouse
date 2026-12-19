/**
 * @file silence.ts
 * @description The maths of "trim silence", pure: the level of a block of samples, and a small state machine that turns a stream of levels into a playback speed. A quiet stretch longer than MIN_QUIET_MS is played faster (SKIP_FACTOR times the speed, never past MAX_RATE) until the voice comes back; the time that saves is counted in seconds at the speed the listener chose.
 * Used by: lib/player/effects.
 */

/** Below this root-mean-square level (about -38 dB) a block counts as quiet. */
export const QUIET_LEVEL = 0.0125;
/** How long it must stay quiet before it is hurried: a breath between words is left alone. */
export const MIN_QUIET_MS = 250;
/** The speed up while quiet, as a multiple of the chosen speed. */
export const SKIP_FACTOR = 2.5;
/** Browsers mute audio played faster than this. */
export const MAX_RATE = 4;

export interface TrimState {
  quietMs: number;
  fast: boolean;
}

export const TRIM_START: TrimState = { quietMs: 0, fast: false };

/** The root-mean-square level of a block of samples (0 to 1). */
export function rmsOf(samples: ArrayLike<number>): number {
  const n = samples.length;
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / n);
}

/** One step: `level` was measured over the last `dtMs`, `base` is the chosen speed. Returns the next state, the speed to play at, and the seconds saved (at the chosen speed) over this step. */
export function stepTrim(state: TrimState, level: number, dtMs: number, base: number): { state: TrimState; rate: number; saved: number } {
  if (level >= QUIET_LEVEL) return { state: TRIM_START, rate: base, saved: 0 };
  const quietMs = state.quietMs + dtMs;
  if (quietMs < MIN_QUIET_MS) return { state: { quietMs, fast: false }, rate: base, saved: 0 };
  const rate = Math.min(MAX_RATE, base * SKIP_FACTOR);
  return { state: { quietMs, fast: true }, rate, saved: (dtMs / 1000) * (rate / base - 1) };
}

/** "12 min", "1 h 5 min", "40 s": how much time was saved, in plain words. */
export function savedText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const minutes = Math.round(s / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
