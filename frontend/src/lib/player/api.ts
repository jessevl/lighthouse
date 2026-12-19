/**
 * @file api.ts
 * @description The player façade every other surface imports. Starting something puts it first in its queue (Up next, or Watch later for a video) and plays it through the engine of its kind; `enqueue` only adds it. The state hook reports what is loaded, or idle: the band and the capsule appear only once something has played (this session, or the last item restored after a reload when it played in the last 12 hours), not because Up next has items. `usePlayerOrNext` is the older view for the Today shelf: what is loaded, else Up next's first item, paused.
 * Beyond the engine contract: `next`, `play`, `previous`, `nextChapter`, `previousChapter`, `setRate`, `setSleep`, the hooks `usePlayerChapters` and `usePlayerRules`, and an optional second argument `from` on `report`. Also `claimVideo` (the video engine hands itself to the player when it starts, so only one thing plays), `dismissPlayer`, `setDockView`, `useDockView`, `setFloatCorner` and `usePlayerOrNext`; `openNowPlaying` opens the video page in Watch when a video is loaded.
 * Used by: Listen, Watch, Today, Search, the band, the phone capsule, the entry menus.
 */
import { useMemo } from 'react';
import { useEntriesStore } from '@/stores/entries';
import { useMediaStore } from '@/stores/media';
import type { Entry, FeedMediaRules } from '@/types/api';
import * as controller from './controller';
import { registerEngine } from './engines';
import { setDockView, setFloatCorner, setSheetOpen, usePlayerStore } from './store';
import { dockViewOf, type DockView } from './dock';
import { IDLE_PLAYER, type PlayerChapter, type PlayerKind, type PlayerReport, type PlayerState } from './types';

export { registerEngine, setDockView, setFloatCorner };
export { claimVideo, next, nextChapter, play, previous, previousChapter, setRate, setSleep } from './controller';

/** Puts the entry first in its queue and plays it. A story or episode that is already loaded toggles between play and pause. */
export function playNow(kind: PlayerKind, entry: Entry): void {
  controller.playNow(kind, entry);
}

/** Adds the entry to its queue: `next` plays it after the current one, `last` at the end. When nothing is loaded it waits, paused, in the band. */
export function enqueue(kind: PlayerKind, entry: Entry, at: 'next' | 'last'): void {
  void useMediaStore.getState().add(controller.queueFor(kind), kind, entry, at);
}

/** Plays one item of a queue (by queue item id); it moves to the top. */
export function playQueueItem(itemId: string): void {
  controller.playQueueItem(itemId);
}

export function togglePlay(): void {
  controller.togglePlay();
}

export function seekTo(sec: number): void {
  controller.seekTo(sec);
}

/** Skips by `delta` seconds (negative goes back). */
export function skip(delta: number): void {
  controller.skip(delta);
}

/** Opens the Now playing view (Listen) or, on a phone, its sheet. A video opens its own page in Watch instead. */
export function openNowPlaying(): void {
  const { kind, entry } = usePlayerStore.getState();
  if (kind === 'video' && entry) {
    useEntriesStore.getState().setFilter({ mediaType: 'watch', feedId: null, categoryId: null, starred: false, status: 'all' });
    useMediaStore.getState().setWatchView({ name: 'video', entryId: entry.id, feedId: entry.feed_id });
    return;
  }
  if (usePlayerStore.getState().phone) {
    setSheetOpen(true);
    return;
  }
  useEntriesStore.getState().setFilter({ mediaType: 'listen', feedId: null, categoryId: null, starred: false, status: 'all' });
  useMediaStore.getState().setListenView({ name: 'now' });
}

/** What an engine calls to tell the player where it is. `from` is the engine's kind: a report from an engine that is no longer the current one is ignored. */
export function report(r: PlayerReport, from?: PlayerKind): void {
  controller.onReport(r, from);
}

/** Stops what plays and puts the band (or the capsule) away until the next play. Up next is left as it is. */
export function dismissPlayer(): void {
  controller.stopPlayer();
  setSheetOpen(false);
}

/** How the loaded item shows away from its own page: the floating window (a video), the band's bar or the pill. */
export function useDockView(): DockView {
  return usePlayerStore((s) => dockViewOf(s.kind === 'video', s.videoDock, s.minimised));
}

/** The player's state: what is loaded, or idle. Up next waiting is not "loaded". */
export function usePlayerState(): PlayerState {
  const s = usePlayerStore();
  return useMemo(
    (): PlayerState =>
      s.item ? { item: s.item, entry: s.entry, kind: s.kind, playing: s.playing, position: s.position, duration: s.duration, rate: s.rate, chapter: s.chapter, sleep: s.sleep } : IDLE_PLAYER,
    [s.item, s.entry, s.kind, s.playing, s.position, s.duration, s.rate, s.chapter, s.sleep],
  );
}

/** What is loaded, else Up next's first item, paused (the Today shelf's On air tile offers it). */
export function usePlayerOrNext(): PlayerState {
  const loaded = usePlayerState();
  const first = useMediaStore((m) => m.upNext[0] ?? null);
  return useMemo((): PlayerState => {
    if (loaded.item) return loaded;
    if (first) {
      const seconds = first.entry?.progress?.seconds ?? 0;
      return { ...IDLE_PLAYER, item: first, entry: first.entry, kind: first.kind, position: seconds, duration: first.entry?.duration ?? first.entry?.progress?.duration ?? 0 };
    }
    return IDLE_PLAYER;
  }, [loaded, first]);
}

/** The chapters of what is loaded (episodes and videos), sorted. */
export function usePlayerChapters(): PlayerChapter[] {
  return usePlayerStore((s) => s.chapters);
}

/** The loaded show's rules, once known. */
export function usePlayerRules(): FeedMediaRules | null {
  return usePlayerStore((s) => s.rules);
}
