/**
 * Offline Sync Queue
 *
 * Lightweight queue stored in localStorage, for mutations made while offline.
 * Flushed when the app comes back online or on tab focus.
 *
 * Replays go through the API client, which sends the Bearer token and renews it first when it ran out or is about to
 * (api/session), so a queue that waited for days still goes out. While nobody is signed in (signed out, or the server
 * ended the session) nothing is sent and nothing is dropped: the items stay until the person signs in again.
 */

import { api } from '@/api/client';
import { KEYS } from '@/lib/storage-keys';

interface SyncBase {
  id: string;
  timestamp: number;
}

/** One queued write; the payload each type carries is what applySyncItem sends. */
export type SyncItem = SyncBase &
  (
    | { type: 'book-progress'; payload: { bookId: string; cfi?: string; percentage?: number; chapter?: string } }
    | { type: 'mark-read' | 'mark-unread' | 'toggle-bookmark'; payload: { entryId: string } }
    | { type: 'set-bookmark'; payload: { entryId: string; starred?: boolean } }
    // What a reader keeps while offline: highlights of stories and books, and page bookmarks (see lib/offline/keep-queue).
    | { type: 'keep-add'; payload: { scope: KeepScope; parentId: string; id: string; data: Record<string, unknown> } }
    | { type: 'keep-edit'; payload: { scope: 'entry' | 'book'; parentId: string; id: string; patch: Record<string, unknown> } }
    | { type: 'keep-remove'; payload: { scope: KeepScope; parentId: string; id: string } }
  );

/** What a kept item belongs to: a story's highlight, a book's highlight, a book's bookmark. */
export type KeepScope = 'entry' | 'book' | 'bookmark';

/** A SyncItem before it is stamped; Omit is applied to each member so the type/payload pairing survives. */
type NewSyncItem = SyncItem extends infer T ? (T extends SyncItem ? Omit<T, 'timestamp'> : never) : never;

const QUEUE_KEY = KEYS.syncQueue;

function getQueue(): SyncItem[] {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
}

const queueListeners = new Set<() => void>();

function setQueue(queue: SyncItem[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  queueListeners.forEach((l) => l());
}

let flushing = false;
const flushListeners = new Set<() => void>();
function setFlushing(next: boolean) {
  flushing = next;
  flushListeners.forEach((l) => l());
}
/** Whether the queue is being sent right now (the beam syncs while it is). For useSyncExternalStore. */
export function isFlushingSyncQueue(): boolean {
  return flushing;
}
export function subscribeSyncFlushing(listener: () => void): () => void {
  flushListeners.add(listener);
  return () => void flushListeners.delete(listener);
}

/** Calls `listener` whenever the queue changes (the sync dot shows waiting read marks). For useSyncExternalStore. */
export function subscribeSyncQueue(listener: () => void): () => void {
  queueListeners.add(listener);
  return () => void queueListeners.delete(listener);
}

/** Add an item to the sync queue. Deduplicates by id (last write wins). */
export function enqueue(item: NewSyncItem) {
  const queue = getQueue().filter(q => q.id !== item.id);
  queue.push({ ...item, timestamp: Date.now() } as SyncItem);
  setQueue(queue);
}

/** Drop a queued item (a read mark that an Undo cancels before it was ever sent). */
export function dequeue(id: string) {
  const queue = getQueue();
  const next = queue.filter(q => q.id !== id);
  if (next.length !== queue.length) setQueue(next);
}

/**
 * The Read later flag a queued item will set for this story: true or false for a `set-bookmark`, or null when nothing (or only a `toggle-bookmark`, whose result is unknown) is queued.
 */
export function getQueuedStarred(entryId: string): boolean | null {
  for (const q of getQueue()) {
    if (q.type === 'set-bookmark' && q.payload.entryId === entryId) return Boolean(q.payload.starred);
  }
  return null;
}

/** A copy of the queued items, oldest first (the keep queue reads it to merge edits and to say what waits). */
export function getQueueItems(): SyncItem[] {
  return getQueue();
}

/** Get current queue length (for UI badge). */
export function getSyncQueueLength(): number {
  return getQueue().length;
}

/**
 * Attempt to flush the queue. Called on:
 *  - `online` event
 *  - Tab focus/visibility (if online)
 *  - After successful API call
 */
export async function flushSyncQueue(): Promise<void> {
  if (!navigator.onLine || !api.isAuthenticated()) return;

  const queue = getQueue();
  if (queue.length === 0 || flushing) return;

  setFlushing(true);
  const remaining: SyncItem[] = [];

  for (const item of queue) {
    // The session can end mid-flush (a renewal the server refused): keep the rest for the next sign-in.
    if (!api.isAuthenticated()) {
      remaining.push(item);
      continue;
    }
    try {
      await applySyncItem(item);
    } catch {
      remaining.push(item); // keep for retry
    }
  }

  setQueue(remaining);
  setFlushing(false);
}

async function applySyncItem(item: SyncItem): Promise<void> {
  switch (item.type) {
    case 'book-progress':
      await api.updateBookProgress(item.payload.bookId, {
        cfi: item.payload.cfi,
        percentage: item.payload.percentage,
        chapter: item.payload.chapter,
      });
      break;

    case 'mark-read':
      await api.updateEntries({
        entry_ids: [item.payload.entryId],
        status: 'read',
      });
      break;

    case 'mark-unread':
      await api.updateEntries({
        entry_ids: [item.payload.entryId],
        status: 'unread',
      });
      break;

    case 'toggle-bookmark':
      // Items queued before Read later was one list: they still flush as a toggle.
      await api.toggleBookmark(item.payload.entryId);
      break;

    case 'set-bookmark':
      await api.setBookmark(item.payload.entryId, Boolean(item.payload.starred));
      break;

    case 'keep-add':
      await ignoreGone(() => api.sendKeepAdd(item.payload.scope, item.payload.parentId, { ...item.payload.data, id: item.payload.id }));
      break;

    case 'keep-edit':
      await ignoreGone(() => api.sendKeepEdit(item.payload.scope, item.payload.parentId, item.payload.id, item.payload.patch));
      break;

    case 'keep-remove':
      await ignoreGone(() => api.sendKeepRemove(item.payload.scope, item.payload.parentId, item.payload.id));
      break;
  }
}

/** A highlight or book that is gone from the server (a 404) cannot be sent anything: the item is done, not kept for retry. */
async function ignoreGone(send: () => Promise<unknown>): Promise<void> {
  try {
    await send();
  } catch (error) {
    if (error instanceof Error && /^API Error 404/.test(error.message)) return;
    throw error;
  }
}
