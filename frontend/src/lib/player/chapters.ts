/**
 * @file chapters.ts
 * @description Where an episode's chapters come from: the ones the feed carries in `media_meta.chapters` (podcast:chapters or ID3, read by the server), else the file the feed points to (`getEntryChapters`), else timestamps in the show notes. A failed fetch falls through to the notes.
 * Used by: lib/player/controller.
 */
import { api } from '@/api/client';
import { extractChapters } from '@/lib/podcast-chapters';
import type { Entry } from '@/types/api';
import { cleanChapters } from './rules';
import type { PlayerChapter } from './types';

/** Chapters that need no request: the feed's own, else the timestamps in the notes. */
export function inlineChapters(entry: Entry | null): PlayerChapter[] {
  if (!entry) return [];
  const own = cleanChapters(entry.media_meta?.chapters);
  if (own.length > 0) return own;
  if (entry.media_meta?.chapters_url) return [];
  return cleanChapters(extractChapters(entry.content ?? '').map((c) => ({ t: c.time, title: c.title })));
}

/** All the ways, in order. Never throws. */
export async function loadChapters(entry: Entry | null): Promise<PlayerChapter[]> {
  const quick = inlineChapters(entry);
  if (quick.length > 0 || !entry) return quick;
  if (entry.media_meta?.chapters_url) {
    try {
      const fetched = cleanChapters(await api.getEntryChapters(entry.id));
      if (fetched.length > 0) return fetched;
    } catch {
      /* the server may not serve them yet: use the notes */
    }
    return cleanChapters(extractChapters(entry.content ?? '').map((c) => ({ t: c.time, title: c.title })));
  }
  return [];
}
