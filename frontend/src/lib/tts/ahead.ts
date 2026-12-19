/**
 * @file ahead.ts
 * @description Deletes speech caches that nothing reads, to give their space back: rendered audio
 * (`lighthouse-tts-audio-v1`), a voice model (`lighthouse-tts-kitten-v1`) and its runtime (`tts-runtime`). The voice is
 * the server's (Compass).
 * Used by: stores/tts.
 */

/** The Cache Storage name of the unused audio cache. */
export const LEGACY_AUDIO_CACHE = 'lighthouse-tts-audio-v1';

/** Deletes the unused audio cache, where there is one. Safe to call on every start. */
export function dropLegacyAudioCache(): void {
  try {
    if (typeof caches !== 'undefined') void caches.delete(LEGACY_AUDIO_CACHE).catch(() => {});
  } catch {
    /* Cache Storage blocked: nothing was stored there either */
  }
}

/** The caches of an on-device voice, which the app does not use. */
export const ON_DEVICE_VOICE_CACHES = ['lighthouse-tts-kitten-v1', 'tts-runtime'];

/** Deletes the on-device voice's model and runtime, where they are. Safe to call on every start. */
export function dropOnDeviceVoice(): void {
  try {
    if (typeof caches !== 'undefined') for (const name of ON_DEVICE_VOICE_CACHES) void caches.delete(name).catch(() => {});
  } catch {
    /* Cache Storage blocked: nothing was stored there either */
  }
}
