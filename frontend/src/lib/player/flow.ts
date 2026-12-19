/**
 * @file flow.ts
 * @description The queue-driven part of the player as pure functions: what plays after an item ends, and what an ending does to the queue. The controller runs them against the media store.
 * Used by: lib/player/controller.
 */
import type { Entry, MediaState, QueueItem, QueueKind } from '@/types/api';
import { itemKey } from './store';

/** What plays next: the first item of the queue that is not the one that just ended. Null at the end of the queue (the player stops, §17). */
export function nextToPlay(queue: readonly QueueItem[], ended: Pick<QueueItem, 'kind' | 'entry_id'> | null): QueueItem | null {
  const key = ended ? itemKey(ended) : null;
  return queue.find((item) => itemKey(item) !== key) ?? null;
}

/** What happens to an item that ended: an episode or video is set to `played` (which marks it read and takes its row out of the queue), a story leaves the queue and is marked read. */
export type EndingAction =
  | { type: 'state'; state: MediaState }
  | { type: 'remove'; markRead: boolean };

export function endingFor(kind: QueueKind): EndingAction {
  if (kind === 'episode' || kind === 'video') return { type: 'state', state: 'played' };
  return { type: 'remove', markRead: true };
}

/** A queue with the item moved to the front (a row played from the middle). Same items, new order. */
export function frontFirst(queue: readonly QueueItem[], id: string): string[] {
  return [id, ...queue.filter((i) => i.id !== id).map((i) => i.id)];
}

/** What plays when Up next has run out and the setting says "Continue with New": the newest episode in New (entries come newest first) that has audio and is not the one that just ended. Null when New has none, and the player stops. */
export function continueFromNew(entries: readonly Entry[], endedEntryId: string | null): Entry | null {
  return entries.find((e) => e.id !== endedEntryId && (e.media_state ?? 'new') === 'new' && (e.enclosures ?? []).length > 0) ?? null;
}

/** Up next's order with `id` right after the first item (plays next), unchanged when it is already first. Same items. */
export function playNextOrder(queue: readonly QueueItem[], id: string): string[] {
  if (queue[0]?.id === id) return queue.map((i) => i.id);
  const rest = queue.filter((i) => i.id !== id).map((i) => i.id);
  return [...rest.slice(0, 1), id, ...rest.slice(1)];
}
