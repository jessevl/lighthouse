/**
 * @file captions.ts
 * @description The rules for drawing a video's captions ourselves: YouTube's own caption line prints over our control bar and the IFrame API cannot move it, so the server reads the tracks and timed cues (captions.go) and the layer draws the current cue. Pure functions: which cue shows at a time, which track to start with, how a track is named in the menu.
 * Used by: lib/youtube/engine, components/watch (CaptionLayer, VideoControls).
 */
import type { CaptionCue, CaptionTrack } from '@/types/api';

/** The key a track is picked by (a language can have a written and an automatic track). */
export const trackKey = (t: CaptionTrack): string => `${t.lang}|${t.auto ? 'auto' : 'own'}`;

/** What the menu calls a track: YouTube's name, with the automatic ones marked once. */
export function trackLabel(t: CaptionTrack): string {
  if (!t.auto) return t.name;
  return /auto/i.test(t.name) ? t.name : `${t.name} (auto-generated)`;
}

/** The cue showing at `seconds` (the last one that started and has not ended), or null. Cues are sorted by start. */
export function cueAt(cues: CaptionCue[] | null, seconds: number): CaptionCue | null {
  if (!cues || cues.length === 0) return null;
  const ms = seconds * 1000;
  let lo = 0;
  let hi = cues.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].s <= ms) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  // Automatic cues overlap; the latest one that started wins.
  return found >= 0 && cues[found].e > ms ? cues[found] : null;
}

/** The track to start with: the one picked before in this session, else a written track in the browser's language, then an automatic one in it, then any written track, then the first. */
export function pickTrack(tracks: CaptionTrack[], pickedKey: string | null, language: string): CaptionTrack | null {
  if (tracks.length === 0) return null;
  const same = pickedKey ? tracks.find((t) => trackKey(t) === pickedKey) : undefined;
  if (same) return same;
  const base = language.toLowerCase().split('-')[0];
  const inLang = (t: CaptionTrack) => t.lang.toLowerCase().split('-')[0] === base;
  return tracks.find((t) => inLang(t) && !t.auto) ?? tracks.find(inLang) ?? tracks.find((t) => !t.auto) ?? tracks[0];
}
