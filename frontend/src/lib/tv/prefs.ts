/**
 * @file prefs.ts
 * @description Live TV's choices kept on this device (KEYS.tv): the volume and mute, the favourite channels, the last
 * channel watched (offered again when TV opens), whether the lights are down, captions, and the view (channels or the
 * guide grid). Read leniently: a missing or broken value falls back to its default.
 * Used by: lib/tv/engine.
 */
import { KEYS } from '@/lib/storage-keys';

export interface TvPrefs {
  volume: number;
  muted: boolean;
  favourites: string[];
  last: string | null;
  captions: boolean;
  view: 'channels' | 'guide';
}

export const DEFAULT_PREFS: TvPrefs = { volume: 0.8, muted: false, favourites: [], last: null, captions: false, view: 'channels' };

export function parsePrefs(raw: string | null): TvPrefs {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<TvPrefs>) : {};
    return {
      volume: typeof v.volume === 'number' && v.volume >= 0 && v.volume <= 1 ? v.volume : DEFAULT_PREFS.volume,
      muted: v.muted === true,
      favourites: Array.isArray(v.favourites) ? v.favourites.filter((f): f is string => typeof f === 'string').slice(0, 100) : [],
      last: typeof v.last === 'string' ? v.last : null,
      captions: v.captions === true,
      view: v.view === 'guide' ? 'guide' : 'channels',
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function readPrefs(): TvPrefs {
  try {
    return parsePrefs(localStorage.getItem(KEYS.tv));
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function writePrefs(p: TvPrefs): void {
  try {
    localStorage.setItem(KEYS.tv, JSON.stringify(p));
  } catch {
    // Private mode or full: the choices last for this visit.
  }
}
