/**
 * @file full-text.ts
 * @description The text Listen speaks: the full article when one has been fetched (the reader view's "Reader view", its automatic fetch for short feeds, or Listen fetching it), else the feed's own content. Fetched articles are kept for the session by story id, so the reader and the player share them.
 * Listen fetches the article first when the feed only gave a preview and the story can be fetched (an RSS story with a link, not a video or a podcast, and a feed that does not already deliver full text).
 * Used by: ArticleReader (remembers what it fetched), stores/tts (playEntry), TTSButton and lib/listen-queue.
 */
import { api } from '@/api/client';
import { stripHtml } from '@/lib/utils';
import type { Entry } from '@/types/api';

/** Shorter than this (in characters of text) and the feed's content is taken for a preview. */
export const PREVIEW_CHARS = 1500;

const FULL = new Map<string, string>();

/** Keeps a fetched article for the session. */
export function rememberFullText(id: string, html: string | null | undefined): void {
  if (html && html.trim()) FULL.set(id, html);
}

const textLength = (html: string) => stripHtml(html).trim().length;

/** The best text known now: the fetched article when it holds more than the feed's content. */
export function fullTextOf(entry: Entry): string {
  const fetched = FULL.get(entry.id);
  const own = entry.content || '';
  return fetched && textLength(fetched) > textLength(own) ? fetched : own;
}

/** Whether the original article can be fetched for this story (the reader view's rule). */
export function canFetchFullText(entry: Entry): boolean {
  const source = entry.feed?.source_type || 'rss';
  const media = /youtube\.com|youtu\.be/.test(entry.url) || !!entry.enclosures?.some((e) => /^(audio|video)\//.test(e.mime_type ?? ''));
  return !!entry.url && source === 'rss' && !media && entry.feed?.content_fetch_policy !== 'always';
}

/** Listen should fetch the article first: nothing fetched yet, the feed's text looks like a preview, and fetching is possible. */
export function needsFullText(entry: Entry): boolean {
  return !FULL.has(entry.id) && canFetchFullText(entry) && textLength(entry.content || '') < PREVIEW_CHARS;
}

/** The full article (fetched and remembered when needed); the feed's content when fetching fails. */
export async function loadFullText(entry: Entry): Promise<string> {
  if (!needsFullText(entry)) return fullTextOf(entry);
  try {
    const full = await api.fetchOriginalContent(entry.id);
    rememberFullText(entry.id, full.content);
  } catch {
    /* the feed's own text will do */
  }
  return fullTextOf(entry);
}
