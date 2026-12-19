/**
 * @file useShelf.ts
 * @description The cover's "From your shelf" tiles, computed live: the book you are reading, On air (the episode in play or first in Up next) and On screen (the video in progress). Also how a tile and the Quote page leave Today for the reader, the way the Continue row does.
 * Used by: templates/Cover, templates/QuotePage.
 */
import { useEffect, useMemo } from 'react';
import { useWatchNew } from '@/components/watch/watch-new';
import { useEffectiveOfflineState } from '@/hooks/useEffectiveOfflineState';
import { shelfTiles, type ShelfTile } from '@/lib/edition/shelf';
import { playNow, playQueueItem, usePlayerOrNext } from '@/lib/player/api';
import { useVideoStore } from '@/lib/youtube/store';
import { useBooksStore } from '@/stores/books';
import { useEntriesStore } from '@/stores/entries';
import { useMediaStore } from '@/stores/media';
import { useSettingsStore } from '@/stores/settings';
import type { Book } from '@/types/api';

/** Leaves Today for the Books view, whose stage draws the reader. */
function goTo(mediaType: 'books' | 'listen' | 'watch') {
  useEntriesStore.getState().setFilter({ status: 'all', feedId: null, categoryId: null, starred: false, searchQuery: '', mediaType });
}

export function openBookFromToday(book: Book): void {
  goTo('books');
  useBooksStore.getState().openReader(book);
}

/** A tile resumes: the book opens, the episode plays through the player, the video opens on its page. */
export function openShelfTile(tile: ShelfTile): void {
  if (tile.book) return openBookFromToday(tile.book);
  if (!tile.entry) return;
  if (tile.kind === 'air') {
    goTo('listen');
    if (tile.itemId != null) playQueueItem(tile.itemId);
    else playNow('episode', tile.entry);
  } else if (tile.kind === 'screen') {
    goTo('watch');
    useMediaStore.getState().setWatchView({ name: 'video', entryId: tile.entry.id });
  }
}

/** The shelf's tiles. `enabled` is false on a past issue: nothing is loaded for it. */
export function useShelfTiles(enabled = true): ShelfTile[] {
  const books = useBooksStore((s) => s.books);
  const progress = useBooksStore((s) => s.progressCache);
  const activity = useBooksStore((s) => s.recentBookActivity);
  const player = usePlayerOrNext();
  const video = useVideoStore((s) => s.entry);
  const position = useVideoStore((s) => s.position);
  const duration = useVideoStore((s) => s.duration);
  const watchLater = useMediaStore((s) => s.watchLater);
  const newVideos = useWatchNew((s) => s.entries);
  const eink = useSettingsStore((s) => s.einkMode);
  const { effectiveOffline } = useEffectiveOfflineState();

  useEffect(() => {
    if (!enabled || effectiveOffline) return;
    if (useBooksStore.getState().books.length === 0) void useBooksStore.getState().fetchBooks().catch(() => {});
    if (eink) return;
    const m = useMediaStore.getState();
    if (m.watchLater.length === 0) void m.load('watch_later');
    const n = useWatchNew.getState();
    if (!n.loaded) void n.load();
  }, [enabled, effectiveOffline, eink]);

  return useMemo(
    () =>
      enabled
        ? shelfTiles({
            books,
            progress,
            activity,
            // eslint-disable-next-line react-hooks/purity -- the memo re-runs only when the shelf's data changes; reading the clock then is the point
            now: Date.now(),
            player: { item: player.item, entry: player.entry, kind: player.kind, position: player.position, duration: player.duration },
            // Watch is hidden in e-ink, so its video has no page to open.
            video: eink ? null : { entry: video, position, duration },
            watchLater: eink ? [] : watchLater,
            newVideos: eink ? [] : newVideos,
          })
        : [],
    [enabled, books, progress, activity, player.item, player.entry, player.kind, player.position, player.duration, video, position, duration, watchLater, newVideos, eink],
  );
}
