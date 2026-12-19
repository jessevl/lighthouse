/**
 * @file open-video.ts
 * @description Opening a video from anywhere in Watch: it starts in the video engine, which hands it to the player (claimVideo, as Play now: first in Watch later, whatever else played stops), and the stage shows its page. Playing one video by hand ends a Play all.
 * Float sends the playing video to the floating window and the page back where it came from.
 * Used by: NewGrid, WatchLater, History, ChannelPage, VideoPage, VideoControls.
 */
import { setDockView } from '@/lib/player/api';
import { api } from '@/api/client';
import { videoEngine } from '@/lib/youtube/engine';
import { useMediaStore } from '@/stores/media';
import type { Entry } from '@/types/api';
import { getOrigin } from './origin';

export function openVideo(entry: Entry): void {
  videoEngine.setPlayAll(false);
  videoEngine.open(entry);
  useMediaStore.getState().setWatchView({ name: 'video', entryId: entry.id });
  // The page opens at once from the list's copy; the saved place is read again, in case another device moved it on.
  void api.getEntry(entry.id).then((full) => videoEngine.refreshResume(full)).catch(() => undefined);
}

/** Play all: from the top of Watch later, each video after the last. */
export function playAllLater(): void {
  const first = useMediaStore.getState().watchLater.find((i) => i.entry);
  if (!first?.entry) return;
  videoEngine.open(first.entry);
  videoEngine.setPlayAll(true);
  useMediaStore.getState().setWatchView({ name: 'video', entryId: first.entry.id });
}

/** Play all over a list that is not Watch later (a playlist): it plays in its order and Watch later stays as it is. The end card follows the same list. */
export function playSession(entries: Entry[]): void {
  const first = entries[0];
  if (!first) return;
  videoEngine.open(first);
  videoEngine.setPlayAll(true, entries);
  useMediaStore.getState().setWatchView({ name: 'video', entryId: first.id });
}

/** Float: the video goes on in the floating window (components/player/FloatPlayer) and the page goes back to where it was opened from. */
export function floatAway(): void {
  setDockView('float');
  useMediaStore.getState().setWatchView(getOrigin());
}
