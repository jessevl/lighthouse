/**
 * @file keep-queue.ts
 * @description What a reader keeps while offline: highlights (of stories and of books), their notes and colours, and page bookmarks. The caller draws the change at once and, when the request cannot reach the server, hands it here. Items go into the offline sync queue (lib/offline/sync-queue) and are sent in order when the app is back online. Ids are chosen on the device (15 lowercase letters or digits, which the server accepts), so a highlight keeps one id from the moment it is drawn, and an edit or a removal made before the add was sent merges into it: a highlight added and removed offline never reaches the server. `pendingKeepIds` says what still waits, for the quiet "Waiting to sync" mark.
 * Used by: stores/articleHighlights, stores/books.
 */
import { dequeue, enqueue, getQueueItems, type KeepScope, type SyncItem } from './sync-queue';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** A new id the server accepts for a row made on this device. */
export function newKeepId(random: () => number = Math.random): string {
  let id = '';
  for (let i = 0; i < 15; i++) id += ALPHABET[Math.floor(random() * ALPHABET.length)];
  return id;
}

/** A request that failed because the server could not be reached (no connection), not because it said no. */
export function isOfflineFailure(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return error instanceof TypeError;
}

const addKey = (id: string) => `keep-add:${id}`;
const editKey = (id: string) => `keep-edit:${id}`;
const removeKey = (id: string) => `keep-remove:${id}`;

function find<T extends SyncItem['type']>(type: T, key: string): Extract<SyncItem, { type: T }> | undefined {
  return getQueueItems().find((q) => q.type === type && q.id === key) as Extract<SyncItem, { type: T }> | undefined;
}

/** Queues a new highlight or bookmark. `data` is what the create route takes; the id and time are added here. */
export function queueKeepAdd(scope: KeepScope, parentId: string, id: string, data: Record<string, unknown>): void {
  enqueue({ id: addKey(id), type: 'keep-add', payload: { scope, parentId, id, data: { created_at: new Date().toISOString(), ...data } } });
}

/** Queues a change of a highlight; an add that is still queued takes it in, and an earlier edit is merged. */
export function queueKeepEdit(scope: 'entry' | 'book', parentId: string, id: string, patch: Record<string, unknown>): void {
  const add = find('keep-add', addKey(id));
  if (add) {
    enqueue({ ...add, payload: { ...add.payload, data: { ...add.payload.data, ...patch } } });
    return;
  }
  const edit = find('keep-edit', editKey(id));
  enqueue({ id: editKey(id), type: 'keep-edit', payload: { scope, parentId, id, patch: { ...(edit?.payload.patch ?? {}), ...patch } } });
}

/** Queues a removal; when the add never left the device, both are dropped. */
export function queueKeepRemove(scope: KeepScope, parentId: string, id: string): void {
  dequeue(editKey(id));
  if (find('keep-add', addKey(id))) {
    dequeue(addKey(id));
    return;
  }
  enqueue({ id: removeKey(id), type: 'keep-remove', payload: { scope, parentId, id } });
}

/** Ids of the highlights and bookmarks whose add or edit has not been sent yet. */
export function pendingKeepIds(): string[] {
  const ids = new Set<string>();
  for (const q of getQueueItems()) {
    if (q.type === 'keep-add' || q.type === 'keep-edit') ids.add(q.payload.id);
  }
  return [...ids];
}

/** The highlights or bookmarks of one story or book whose add still waits in the queue, as the create route's data (an edit queued after the add is already folded in). A reload starts with an empty store; these redraw what was made offline. */
export function queuedKeepAdds(scope: KeepScope, parentId: string): { id: string; data: Record<string, unknown> }[] {
  return getQueueItems().flatMap((q) => (q.type === 'keep-add' && q.payload.scope === scope && q.payload.parentId === parentId ? [{ id: q.payload.id, data: q.payload.data }] : []));
}

/** Ids whose removal has not been sent yet (a list fetched from the server still holds them). */
export function pendingKeepRemovedIds(): string[] {
  return getQueueItems().flatMap((q) => (q.type === 'keep-remove' ? [q.payload.id] : []));
}

/**
 * The server's list, less what a queued removal will delete, plus what is drawn on this device and still waits to be sent;
 * newest first. A fetch must not wipe out what was made offline.
 */
export function mergeWaiting<T extends { id: string; created_at: string }>(server: T[], local: T[]): T[] {
  const removed = new Set(pendingKeepRemovedIds());
  const waiting = new Set(pendingKeepIds());
  const known = new Set(server.map((h) => h.id));
  return [...server.filter((h) => !removed.has(h.id)), ...local.filter((h) => waiting.has(h.id) && !known.has(h.id))].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );
}
