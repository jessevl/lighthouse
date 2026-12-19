/**
 * @file read-later-copies.ts
 * @description The per-device copies behind Read later: each kept story is saved whole (the Entry JSON with its content) as an `article` item in the offline blob cache, so it reads without a connection. This module only knows about copies; whether a story is kept is the server `starred` flag, held by `stores/readLater.ts`.
 * Used by: stores/readLater.ts, stores/entries.ts (the Read later view offline), lib/read-later.ts (deprecated wrappers).
 */
import { useMemo } from 'react';
import {
  getCachedBlob,
  getOfflineItem,
  getOfflineRegistry,
  removeOfflineItem,
  saveArticleOfflineData,
  type OfflineItem,
} from '@/lib/offline/blob-cache';
import { useOfflineStore } from '@/stores/offline';
import type { Entry } from '@/types/api';

/** Fires on `window` after the kept stories or their copies change. */
export const READ_LATER_CHANGED = 'read-later-changed';

const idOf = (entryId: string) => String(entryId);
const isArticle = (item: OfflineItem) => item.type === 'article';
const newestFirst = (a: OfflineItem, b: OfflineItem) => b.savedAt - a.savedAt;

export function notifyReadLaterChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(READ_LATER_CHANGED));
}

export function hasCopy(entryId: string): boolean {
  return getOfflineItem('article', idOf(entryId)) !== null;
}

/** Saves the whole entry on this device. Rejects when the Cache API is unavailable (an insecure context): callers skip the copy then. */
export async function saveCopy(entry: Entry): Promise<void> {
  const body = new Blob([JSON.stringify({ ...entry, starred: true })], { type: 'application/json' });
  await saveArticleOfflineData(entry.id, entry.title, body, entry.feed?.title, entry.image_url ?? undefined);
}

/** Drops the copy of a story. It never throws. */
export async function removeCopy(entryId: string): Promise<void> {
  const existing = getOfflineItem('article', idOf(entryId));
  if (existing) await removeOfflineItem(existing.cacheKey);
}

/** Every copy on this device, newest saved first. */
export function listCopies(): OfflineItem[] {
  return getOfflineRegistry().filter(isArticle).sort(newestFirst);
}

/** The ids of the copies on this device. */
export function copyIds(): string[] {
  return listCopies().map((item) => item.id);
}

/** The saved entry, for opening a kept story without a connection. */
export async function loadCopy(entryId: string): Promise<Entry | null> {
  const item = getOfflineItem('article', idOf(entryId));
  if (!item) return null;
  const response = await getCachedBlob(item.cacheKey);
  if (!response) return null;
  try {
    return (await response.json()) as Entry;
  } catch {
    return null;
  }
}

/** The copies on this device, reactive, newest saved first. */
export function useCopies(): OfflineItem[] {
  const registry = useOfflineStore((s) => s.registry);
  return useMemo(() => registry.filter(isArticle).sort(newestFirst), [registry]);
}
