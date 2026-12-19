/**
 * @file entry-meta.ts
 * @description What a list row shows about a story: its picture (the feed's image, or the first good image in the content, found once per story) and its short age ("2h").
 * Used by: components/entries/EntryCard (rows), EntryList.
 */
import { extractFirstImage, shortDate } from './utils';

interface PictureSource {
  id: string;
  image_url?: string | null;
  content: string;
}

const pictureCache = new Map<string, string | null>();
const PICTURE_CACHE_LIMIT = 3000;

/** The story's picture URL, or null. Parsing the content is costly, so the result is remembered. */
export function entryPicture(entry: PictureSource): string | null {
  if (entry.image_url) return entry.image_url;
  const key = `${entry.id}:${entry.content?.length ?? 0}`;
  const hit = pictureCache.get(key);
  if (hit !== undefined) return hit;
  let found: string | null;
  try {
    found = extractFirstImage(entry.content) || null;
  } catch {
    found = null;
  }
  if (pictureCache.size >= PICTURE_CACHE_LIMIT) pictureCache.clear();
  pictureCache.set(key, found);
  return found;
}

/** "now", "5m", "2h", "3d", then a short date: the quiet age in a row's meta line. */
export function formatAge(publishedAt: string, now: number = Date.now()): string {
  const time = new Date(publishedAt).getTime();
  const mins = Math.floor((now - time) / 60_000);
  if (!Number.isFinite(mins) || mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return shortDate(new Date(time), new Date(now));
}
