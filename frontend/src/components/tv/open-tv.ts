/**
 * @file open-tv.ts
 * @description Float: the channel goes on in the floating window (TvFloat) and Watch goes back to Live broadcasts' guide page.
 * Also the way onto the player page: tune in and open it (a tile, the guide's hero), or open it for the channel on.
 * Used by: components/tv (TvView, TvHost, TvGuideView).
 */
import { tvEngine } from '@/lib/tv/engine';
import { useMediaStore } from '@/stores/media';
import type { TvChannel } from '@/types/api';

export function floatTv(): void {
  useMediaStore.getState().setWatchView({ name: 'tv' });
}

/** Tune in and open the player page. */
export function watchChannel(c: TvChannel): void {
  tvEngine.tune(c);
  useMediaStore.getState().setWatchView({ name: 'tvplay' });
}

/** Open the player page for the channel on. */
export function openPlayer(): void {
  useMediaStore.getState().setWatchView({ name: 'tvplay' });
}
