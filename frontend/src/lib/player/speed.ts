/**
 * @file speed.ts
 * @description The rules of the speed menu as pure functions: the presets (0.8 to 3×), the fine stepper (0.05 steps from 0.5 to 3×), and which preset reads as picked. The menu and the keys share them.
 * Used by: components/player/SpeedMenu, lib/player/controller.
 */

export const SPEED_PRESETS = [0.8, 1, 1.2, 1.5, 1.8, 2, 2.5, 3] as const;
export const SPEED_MIN = 0.5;
export const SPEED_MAX = 3;
export const SPEED_STEP = 0.05;

/** A speed kept to the stepper's grid and range ("1.2000000000000002" never reaches the pill). */
export function clampSpeed(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  const stepped = Math.round(rate / SPEED_STEP) * SPEED_STEP;
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, Number(stepped.toFixed(2))));
}

/** One step of the stepper, up (+1) or down (-1). */
export function stepSpeed(rate: number, direction: 1 | -1): number {
  return clampSpeed(clampSpeed(rate) + direction * SPEED_STEP);
}

/** The preset a speed equals, or null for a fine speed (nothing is ticked then). */
export function presetOf(rate: number): (typeof SPEED_PRESETS)[number] | null {
  return SPEED_PRESETS.find((p) => Math.abs(p - rate) < 0.001) ?? null;
}

/** "1.25×". */
export function rateText(rate: number): string {
  return `${Number(rate.toFixed(2))}×`;
}
