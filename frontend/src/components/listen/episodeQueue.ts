/**
 * @file episodeQueue.ts
 * @description Play next and Play last for an episode, with the toast that says what happened. `next` puts it right after what is on air, `last` at the end of Up next; an episode already in Up next moves instead of doubling.
 * Used by: EpisodeMore, NewView.
 */
import { enqueue } from '@/lib/player/api';
import { useToastsStore } from '@/stores/toasts';
import type { Entry } from '@/types/api';

export function playNext(entry: Entry): void {
  enqueue('episode', entry, 'next');
  useToastsStore.getState().push({ message: 'Plays next', durationMs: 3000 });
}

export function playLast(entry: Entry): void {
  enqueue('episode', entry, 'last');
  useToastsStore.getState().push({ message: 'Added to the end of Up next', durationMs: 3000 });
}
