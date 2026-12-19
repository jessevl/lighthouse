/**
 * @file promo.ts
 * @description When YouTube's own overlays over the first seconds of a video are over, so the layer can veil exactly that and no more. Measured on the embed (youtube-nocookie, controls=0) in Chromium at 1280, 640 and 390 px wide: the title card and the bottom row (watch-next card, link button) are gone 4 s after the player starts; the "Includes paid promotion" notice (a box at the top left, 332 px wide, 46 px high, 61 px when its text wraps to three lines) stays about 23 s, about 13 s longer than the `durationMs` of 10 s the watch page names for it. A video whose page names no notice gets no cover for it; when the page could not be read the old 8 s hold applies.
 * Used by: lib/youtube/engine, components/watch/VideoHost.
 */
import { api } from '@/api/client';

/** Seconds of playing after which YouTube's title card and bottom row have gone (measured 4 s from the player's start; 0.5 s of margin). */
export const TITLE_CARD_S = 4.5;
/** What the notice stays beyond the `durationMs` the page names (measured: 22.8 s for 10 s). */
export const PROMO_EXTRA_S = 13;
/** The hold when the watch page could not be read. */
export const UNKNOWN_PROMO_S = 8;

/** Seconds of playing until the paid-promotion notice is over: 0 for a video without one, the page's duration plus the extra for one with, UNKNOWN_PROMO_S when unknown (`null`). */
export function promoCoverSeconds(promoMs: number | null): number {
  if (promoMs == null) return UNKNOWN_PROMO_S;
  if (promoMs <= 0) return 0;
  return promoMs / 1000 + PROMO_EXTRA_S;
}

const known = new Map<string, number | null>();

/** The length in ms of a video's paid-promotion notice, 0 without one, null when unknown. The server reads it from the watch page it already caches for the storyboard, so this is one cheap call per video (and the browser's HTTP cache serves a repeat). */
export function loadPromoMs(videoId: string): Promise<number | null> {
  if (known.has(videoId)) return Promise.resolve(known.get(videoId) ?? null);
  return api
    .getStoryboard(videoId)
    .then((sb) => {
      const ms = sb.paid_promo_ms ?? 0;
      known.set(videoId, ms);
      return ms;
    })
    .catch(() => null);
}
