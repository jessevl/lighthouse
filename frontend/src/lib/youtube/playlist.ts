/**
 * @file playlist.ts
 * @description Followed playlists are channel-kind sources whose feed address carries playlist_id. Pure rules: telling a playlist from a channel, the playlist's order (the place YouTube's feed gave each video, else oldest first), and the owner (the author most of its videos share).
 * Used by: ChannelPage, WatchPane, AddSheet copy.
 */
import type { Entry, Feed } from '@/types/api';

export function playlistIdOf(feed: Pick<Feed, 'feed_url'> | null | undefined): string | null {
  if (!feed?.feed_url) return null;
  try {
    return new URL(feed.feed_url).searchParams.get('playlist_id');
  } catch {
    return null;
  }
}

export const isPlaylist = (feed: Pick<Feed, 'feed_url'> | null | undefined): boolean => playlistIdOf(feed) != null;

/** Playlist order: by the recorded place, videos without one after, oldest first. */
export function playlistOrder(entries: Entry[]): Entry[] {
  const place = (e: Entry) => e.media_meta?.pos || Number.MAX_SAFE_INTEGER;
  return [...entries].sort((a, b) => place(a) - place(b) || Date.parse(a.published_at) - Date.parse(b.published_at));
}

/** The author most of the videos share: the playlist's owner as far as the feed shows. */
export function playlistOwner(entries: Pick<Entry, 'author'>[]): string {
  const n = new Map<string, number>();
  for (const e of entries) if (e.author) n.set(e.author, (n.get(e.author) ?? 0) + 1);
  let best = '';
  for (const [name, c] of n) if (c > (n.get(best) ?? 0)) best = name;
  return best;
}
