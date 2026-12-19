/**
 * @file mediaSession.ts
 * @description One Media Session for every kind: the lock screen and media keys show the title, the show, the picture and the chapter; follow play and pause and the position; and answer play, pause, stop, next and previous, the 15 s and 30 s skips and seeking. It lets go of every handler when nothing is loaded.
 * Used by: components/player/PlayerHost.
 */
import { useEffect } from 'react';
import { entryPicture } from '@/lib/entry-meta';
import { next, previous, seekTo, skip, stopPlayer, togglePlay } from './controller';
import { usePlayerStore } from './store';

const APP_ICON = '/icons/icon-512.png';
const ACTIONS: MediaSessionAction[] = ['play', 'pause', 'stop', 'nexttrack', 'previoustrack', 'seekbackward', 'seekforward', 'seekto'];

function supported(): boolean {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator && typeof MediaMetadata !== 'undefined';
}

/** Artwork for a lock screen: the show's picture, else the story's, else the app icon. */
export function artworkOf(entry: Parameters<typeof entryPicture>[0] & { feed?: { artwork_url?: string } }): string {
  return entry.feed?.artwork_url || entryPicture(entry) || APP_ICON;
}

export function usePlayerMediaSession(): void {
  const item = usePlayerStore((s) => s.item);
  const entry = usePlayerStore((s) => s.entry);
  const playing = usePlayerStore((s) => s.playing);
  const position = usePlayerStore((s) => s.position);
  const duration = usePlayerStore((s) => s.duration);
  const rate = usePlayerStore((s) => s.rate);
  const chapter = usePlayerStore((s) => s.chapter);
  const has = item !== null;

  // What is playing
  useEffect(() => {
    if (!supported() || !item) return;
    const show = entry?.feed?.title ?? '';
    navigator.mediaSession.metadata = new MediaMetadata({
      title: entry?.title ?? item.title,
      artist: chapter ? `${show} · ${chapter.title}` : show,
      album: show,
      artwork: [{ src: entry ? artworkOf(entry) : APP_ICON, sizes: '512x512' }],
    });
  }, [item, entry, chapter]);

  // Playing or paused
  useEffect(() => {
    if (!supported() || !has) return;
    navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
  }, [has, playing]);

  // How far in
  useEffect(() => {
    if (!supported() || !has || typeof navigator.mediaSession.setPositionState !== 'function' || !(duration > 0)) return;
    try {
      navigator.mediaSession.setPositionState({ duration, playbackRate: rate || 1, position: Math.min(position, duration) });
    } catch {
      /* a browser that refuses the numbers keeps the last good state */
    }
  }, [has, duration, rate, position]);

  // The controls
  useEffect(() => {
    if (!supported() || !has) return;
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        /* an action this browser does not know */
      }
    };
    set('play', () => {
      if (!usePlayerStore.getState().playing) togglePlay();
    });
    set('pause', () => {
      if (usePlayerStore.getState().playing) togglePlay();
    });
    set('stop', () => stopPlayer());
    set('nexttrack', () => next());
    set('previoustrack', () => previous());
    set('seekbackward', (details) => skip(-(details.seekOffset ?? 15)));
    set('seekforward', (details) => skip(details.seekOffset ?? 30));
    set('seekto', (details) => {
      if (details.seekTime != null) seekTo(details.seekTime);
    });
    return () => {
      for (const action of ACTIONS) set(action, null);
      navigator.mediaSession.playbackState = 'none';
      navigator.mediaSession.metadata = null;
    };
  }, [has]);
}
