/**
 * @file lights-out.ts
 * @description Lights out for books: from the time set in Settings until 05:00, an open book asks you to stop.
 * Used by: components/books/LightsOut.
 */

/** Lights out holds until this local time. */
export const LIGHTS_OUT_END_MIN = 5 * 60;

/** "23:00" to minutes after midnight; null when it is not a time. */
export function parseClock(value: string | null | undefined): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value ?? '');
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h < 24 && m < 60 ? h * 60 + m : null;
}

/** Lights out shows from the set time until 05:00, wrapping midnight. */
export function isLightsOut(now: Date, lightsOutTime: string | null): boolean {
  const start = parseClock(lightsOutTime);
  if (start === null) return false;
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (start >= LIGHTS_OUT_END_MIN) return minutes >= start || minutes < LIGHTS_OUT_END_MIN;
  return minutes >= start && minutes < LIGHTS_OUT_END_MIN;
}
