/**
 * @file read-later-migration.ts
 * @description The one-time merge of Starred into Read later. `KEYS.readLaterMerged` goes absent -> 'flagged' -> 'done'. Step 1 gives every Read later copy that exists only on this device the server flag (queued when offline). Step 2, online, runs the Read later sync with a copy cap of 100 (the newest starred stories get copies) and then shows one toast, but only when this device held Read later copies before the merge (a fresh account or device never sees the notice). An offline first launch stops after step 1 and finishes the next time it runs online.
 * Used by: routes/__root.tsx (on startup and when the connection returns).
 */
import { api } from '@/api/client';
import { copyIds } from '@/lib/offline/read-later-copies';
import { enqueue } from '@/lib/offline/sync-queue';
import { KEYS } from '@/lib/storage-keys';
import { useReadLaterStore, READ_LATER_COPY_CAP } from '@/stores/readLater';
import { useToastsStore } from '@/stores/toasts';

export type ReadLaterMigrationState = 'flagged' | 'done';

function readState(): ReadLaterMigrationState | null {
  try {
    const value = localStorage.getItem(KEYS.readLaterMerged);
    return value === 'flagged' || value === 'done' ? value : null;
  } catch {
    return null;
  }
}

function writeState(state: ReadLaterMigrationState): void {
  try {
    localStorage.setItem(KEYS.readLaterMerged, state);
  } catch {
    /* storage blocked: the merge runs again next time, which is harmless */
  }
}

let running: Promise<ReadLaterMigrationState | null> | null = null;

/** Runs whatever is left of the migration. Idempotent. Resolves to the state it reached (null when it could not start). */
export function runReadLaterMigration(): Promise<ReadLaterMigrationState | null> {
  if (running) return running;
  running = (async () => {
    let state = readState();
    if (state === 'done') return 'done';
    // Only a device that kept stories before the change gets the notice; a new account or device has nothing to be told about.
    const hadCopies = copyIds().length > 0;

    // Step 1: the copies that exist only here get the server flag.
    if (state === null) {
      await Promise.all(
        copyIds().map(async (id) => {
          const queue = () => enqueue({ id: `bookmark-${id}`, type: 'set-bookmark', payload: { entryId: id, starred: true } });
          if (!navigator.onLine) return queue();
          try {
            await api.setBookmark(id, true);
          } catch {
            queue();
          }
        }),
      );
      writeState('flagged');
      state = 'flagged';
    }

    // Step 2: online only.
    if (!navigator.onLine) return state;
    const result = await useReadLaterStore.getState().sync({ copyCap: READ_LATER_COPY_CAP });
    if (!result) return state;
    writeState('done');

    // N = the server's starred stories plus the copies the server does not list yet (still queued).
    const listed = new Set(result.ids);
    const localOnly = result.complete ? copyIds().filter((id) => !listed.has(id)).length : 0;
    const total = result.total + localOnly;
    if (total > 0 && hadCopies) {
      useToastsStore.getState().push({
        message: `Starred and Read later are one list now: ${total} ${total === 1 ? 'story' : 'stories'} in Read later.`,
      });
    }
    return 'done';
  })()
    .catch(() => null)
    .finally(() => {
      running = null;
    });
  return running;
}
