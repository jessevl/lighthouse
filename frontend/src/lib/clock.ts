/**
 * @file clock.ts
 * @description A time of day as the app writes it: "13:05", local time, 24 hours.
 * Used by: lib/tv/guide, components/watch (VideoPage, VideoControls).
 */
const pad = (n: number) => String(n).padStart(2, '0');

/** "13:05", local time. */
export function clockOf(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
