/** Minutes to listen to a story read aloud, from its reading time. TTS speaks slower than people read. */
export const READ_WPM = 265;
export const LISTEN_WPM = 160;

export function listenMinutes(readingTime: number, speed = 1): number {
  return Math.max(1, Math.round((readingTime * READ_WPM) / LISTEN_WPM / (speed || 1)));
}
