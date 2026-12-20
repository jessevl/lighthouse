/**
 * @file downloads.ts
 * @description Episode downloads: the first `autoDownloadCount` episodes of Up next (at most MAX_AUTO_DOWNLOADS) are saved on this device, on Wi-Fi only unless the setting says otherwise; a download goes 24 hours after its episode is played; a show's `keep_downloads` rule decides what else stays. An episode downloaded by hand (Download on its row) stays until it is played, whatever Up next and the show's rule say; a download removed by hand is not fetched again while the episode waits in Up next. Files live in the offline cache through `savePodcastOffline`; the facts the cleanup needs live in lib/player/local.
 * The policy is pure (`connectionAllows`, `autoTargets`, `toRemove`, `stillDeclined`); `useDownloads()` is what the Downloaded view lists.
 * Used by: components/listen (Downloaded view, episode rows), lib/player/controller, components/player/PlayerHost.
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import { api } from '@/api/client';
import { getOfflineRegistry, isAvailableOffline, removeOfflineItem, savePodcastOffline } from '@/lib/offline/blob-cache';
import { useMediaStore } from '@/stores/media';
import { MAX_AUTO_DOWNLOADS, useSettingsStore } from '@/stores/settings';
import { syncSpeechCopies } from '@/lib/offline/speech-copies';
import { useAiStore } from '@/stores/ai';
import { useToastsStore } from '@/stores/toasts';
import type { Entry, FeedMediaRules, QueueItem } from '@/types/api';
import { pickEnclosure } from './enclosure';
import { MAX_DECLINED, readLocal, writeLocal, type DownloadRecord } from './local';
import { usePlayerStore } from './store';
import { cachedRules, loadRules } from './showRules';

export const PLAYED_KEEP_MS = 24 * 60 * 60 * 1000;

/** One downloaded episode as the Downloaded view lists it. */
export interface DownloadedEpisode {
  entry_id: string;
  enclosure_id: string;
  title: string;
  feed_title: string;
  size_bytes: number;
  saved_at: number;
}

// ── Policy (pure) ──

interface Connection {
  type?: string;
  effectiveType?: string;
}

/** Whether an automatic download may start now: always, unless it is Wi-Fi only and the connection is cellular (or says 2g/3g), or unknown on a phone. A download asked for by hand does not ask. */
export function connectionAllows(wifiOnly: boolean, connection?: Connection | null, phone = false): boolean {
  if (!wifiOnly) return true;
  // Safari has no Network Information API: a desktop is taken to be on a wired or Wi-Fi link, a phone might be on mobile data.
  if (!connection) return !phone;
  if (connection.type === 'cellular') return false;
  return !(connection.effectiveType && /^(slow-2g|2g|3g)$/.test(connection.effectiveType));
}

/** The episodes that should be on the device: the first `count` episodes of Up next (never more than MAX_AUTO_DOWNLOADS), leaving out the shows that keep nothing and the episodes whose download was removed by hand. */
export function autoTargets(
  queue: readonly QueueItem[],
  count: number,
  keepOf: (feedId: string) => FeedMediaRules['keep_downloads'] | undefined,
  declined: ReadonlySet<string> = new Set(),
): Entry[] {
  const out: Entry[] = [];
  const limit = Math.max(0, Math.min(MAX_AUTO_DOWNLOADS, count));
  for (const item of queue) {
    if (out.length >= limit) break;
    if (item.kind !== 'episode' || !item.entry) continue;
    if (keepOf(item.entry.feed_id) === 'none') continue;
    if (declined.has(item.entry.id)) continue;
    out.push(item.entry);
  }
  return out;
}

export interface RemoveContext {
  now: number;
  /** Entry ids that wait in Up next. */
  inQueue: ReadonlySet<string>;
  keepOf: (feedId: string) => FeedMediaRules['keep_downloads'] | undefined;
}

/**
 * The downloads to delete (enclosure ids):
 * - an episode played more than 24 h ago, unless its show keeps the latest two and it is one of them;
 * - an unplayed one that left Up next (`leftAt`) more than 24 h ago, unless its show keeps the latest two and it is one of them, or it was asked for by hand.
 * So an episode downloaded by hand stays until it has been played (and the 24 hours have passed) or it is removed by hand.
 */
export function toRemove(records: Record<string, DownloadRecord>, ctx: RemoveContext): string[] {
  const byFeed = new Map<string, [string, DownloadRecord][]>();
  for (const [id, rec] of Object.entries(records)) {
    const list = byFeed.get(rec.feed_id) ?? [];
    list.push([id, rec]);
    byFeed.set(rec.feed_id, list);
  }
  const out: string[] = [];
  for (const [feedId, list] of byFeed) {
    const keep = ctx.keepOf(feedId);
    const latest2 = new Set(
      [...list]
        .sort((a, b) => b[1].published - a[1].published)
        .slice(0, 2)
        .map(([id]) => id),
    );
    for (const [id, rec] of list) {
      if (rec.playedAt != null) {
        if (ctx.now - rec.playedAt < PLAYED_KEEP_MS) continue;
        if (keep === 'latest2' && latest2.has(id)) continue;
        out.push(id);
      } else if (!rec.manual && !ctx.inQueue.has(rec.entry_id) && rec.leftAt != null && ctx.now - rec.leftAt >= PLAYED_KEEP_MS) {
        if (keep === 'latest2' && latest2.has(id)) continue;
        out.push(id);
      }
    }
  }
  return out;
}

/** The "removed by hand" marks worth keeping: only the episodes still waiting in Up next (one that leaves and comes back may be downloaded again), the newest MAX_DECLINED. */
export function stillDeclined(declined: readonly string[], inQueue: ReadonlySet<string>): string[] {
  return [...new Set(declined.filter((id) => inQueue.has(id)))].slice(-MAX_DECLINED);
}

// ── State ──

interface DownloadsState {
  /** Bumped when the offline registry changes, so lists re-read it. */
  version: number;
  /** Entry ids being downloaded now. */
  busy: string[];
}

const useDownloadsStore = create<DownloadsState>(() => ({ version: 0, busy: [] }));
const bump = () => useDownloadsStore.setState((s) => ({ version: s.version + 1 }));

/** The episodes saved on this device, newest first. */
export function useDownloads(): DownloadedEpisode[] {
  const version = useDownloadsStore((s) => s.version);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` is the registry's change counter: a bump must re-read the list
  return useMemo(() => listDownloads(), [version]);
}

/** The same list, without React. */
export function listDownloads(): DownloadedEpisode[] {
  const records = readLocal().downloads;
  return getOfflineRegistry()
    .filter((item) => item.type === 'podcast')
    .flatMap((item): DownloadedEpisode[] => {
      const rec = records[item.id];
      if (!rec) return [];
      return [{ entry_id: rec.entry_id, enclosure_id: item.id, title: item.title, feed_title: item.feedTitle ?? '', size_bytes: item.sizeBytes, saved_at: item.savedAt }];
    })
    .sort((a, b) => b.saved_at - a.saved_at);
}

/** Whether the episode is saved on this device. */
export function isDownloaded(entry: Pick<Entry, 'enclosures'>): boolean {
  const enclosure = pickEnclosure(entry);
  return enclosure ? isAvailableOffline('podcast', String(enclosure.id)) : false;
}

/** Hook for a row: 'saved', 'saving' or 'none'. */
export function useDownloadState(entry: Pick<Entry, 'id' | 'enclosures'> | null): 'saved' | 'saving' | 'none' {
  const version = useDownloadsStore((s) => s.version);
  const busy = useDownloadsStore((s) => (entry ? s.busy.includes(entry.id) : false));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` is the registry's change counter: a bump must re-read the state
  return useMemo(() => (busy ? 'saving' : entry && isDownloaded(entry) ? 'saved' : 'none'), [busy, entry, version]);
}

const say = (message: string) => useToastsStore.getState().push({ message, durationMs: 4000 });

// ── Actions ──

/** Saves the episode on this device. Resolves when done; a failure says so once when the person asked for it. */
export async function download(entry: Entry, opts: { manual?: boolean } = { manual: true }): Promise<void> {
  const enclosure = pickEnclosure(entry);
  if (!enclosure) {
    if (opts.manual !== false) say('This episode has no audio file to save');
    return;
  }
  const byHand = opts.manual !== false;
  if (byHand) {
    // Asked for again: the automatic downloads may have it back, and a copy they made is kept like one asked for by hand.
    const { declined = [], downloads } = readLocal();
    const rec = downloads[enclosure.id];
    writeLocal({
      declined: declined.filter((id) => id !== entry.id),
      ...(rec && !rec.manual ? { downloads: { ...downloads, [enclosure.id]: { ...rec, manual: true } } } : {}),
    });
  }
  if (isAvailableOffline('podcast', String(enclosure.id))) return;
  if (useDownloadsStore.getState().busy.includes(entry.id)) return;
  useDownloadsStore.setState((s) => ({ busy: [...s.busy, entry.id] }));
  try {
    await savePodcastOffline(enclosure.id, entry.title, enclosure.url, () => api.fetchEnclosureFile(String(enclosure.id)), entry.feed?.title, entry.feed?.artwork_url);
    writeLocal({
      downloads: {
        ...readLocal().downloads,
        [enclosure.id]: { entry_id: entry.id, feed_id: entry.feed_id, published: Date.parse(entry.published_at) || 0, playedAt: null, manual: byHand },
      },
    });
  } catch {
    if (byHand) say('Could not save that episode on this device');
  } finally {
    useDownloadsStore.setState((s) => ({ busy: s.busy.filter((id) => id !== entry.id) }));
    bump();
  }
}

/** Takes the episode's saved copy off this device. Removed by hand (the default), it is not downloaded again while it waits in Up next. */
export async function removeDownload(entry: Pick<Entry, 'enclosures'> & { id?: string }, opts: { byHand?: boolean } = {}): Promise<void> {
  const enclosure = pickEnclosure(entry);
  if (!enclosure) return;
  await removeOfflineItem(`/offline/podcasts/${enclosure.id}`);
  const { downloads, declined = [] } = readLocal();
  const { [enclosure.id]: gone, ...rest } = downloads;
  const entryId = entry.id ?? gone?.entry_id;
  writeLocal({
    downloads: rest,
    ...(opts.byHand !== false && entryId != null ? { declined: [...declined.filter((id) => id !== entryId), entryId].slice(-MAX_DECLINED) } : {}),
  });
  bump();
}

/** The episode was played to the end: its copy goes in 24 hours. */
export function noteEpisodePlayed(entryId: string, now: number = Date.now()): void {
  const downloads = readLocal().downloads;
  const found = Object.entries(downloads).find(([, rec]) => rec.entry_id === entryId);
  if (!found) return;
  writeLocal({ downloads: { ...downloads, [found[0]]: { ...found[1], playedAt: now } } });
}

// ── The upkeep ──

let syncing = false;

/** Saves the first episodes of Up next and clears what is due. Safe to call often. */
export async function syncDownloads(): Promise<void> {
  if (syncing) return;
  syncing = true;
  try {
    const { upNext } = useMediaStore.getState();
    const { downloadsWifiOnly } = useSettingsStore.getState();
    const autoDownloadCount = Math.min(MAX_AUTO_DOWNLOADS, useSettingsStore.getState().autoDownloadCount);
    const conn = (typeof navigator !== 'undefined' ? (navigator as Navigator & { connection?: Connection }).connection : undefined) ?? null;
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    const inQueue = new Set(upNext.map((i) => i.entry_id).filter((id): id is string => id != null));
    const declined = stillDeclined(readLocal().declined ?? [], inQueue);
    writeLocal({ declined });

    // Rules for the shows involved, so a rule of "keep nothing" is honoured.
    await Promise.all(upNext.slice(0, Math.max(autoDownloadCount, 1) + 3).map((i) => loadRules(i.entry?.feed_id)));
    const keepOf = (feedId: string) => cachedRules(feedId)?.keep_downloads;

    if (online && connectionAllows(downloadsWifiOnly, conn, usePlayerStore.getState().phone)) {
      for (const entry of autoTargets(upNext, autoDownloadCount, keepOf, new Set(declined))) {
        if (!isDownloaded(entry)) await download(entry, { manual: false });
      }
    }

    // Note when an unplayed download left Up next (or came back), so it can go a day later.
    const now = Date.now();
    const marked = Object.fromEntries(
      Object.entries(readLocal().downloads).map(([id, rec]) => [id, rec.playedAt == null ? { ...rec, leftAt: inQueue.has(rec.entry_id) ? null : (rec.leftAt ?? now) } : rec]),
    );
    writeLocal({ downloads: marked });
    const records = readLocal().downloads;
    for (const enclosureId of toRemove(records, { now: Date.now(), inQueue, keepOf })) {
      await removeDownload({ enclosures: [{ id: enclosureId, mime_type: 'audio/mpeg' } as NonNullable<Entry['enclosures']>[number]] }, { byHand: false });
    }

    // Stories in Up next go offline with their voice (made ahead on the server by Compass).
    const ai = useAiStore.getState().status;
    const stories = upNext.filter((i) => i.kind === 'story' && i.entry_id).map((i) => i.entry_id as string);
    const allowed = online && !!ai?.can.voice && connectionAllows(downloadsWifiOnly, conn, usePlayerStore.getState().phone);
    await syncSpeechCopies(stories, Object.values(ai?.voice_by_lang ?? {}), allowed);
  } finally {
    syncing = false;
  }
}

/** Keeps the downloads in step with Up next. Returns the stop function. */
export function startDownloads(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const later = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void syncDownloads(), 1500);
  };
  const unsubscribe = useMediaStore.subscribe((s, prev) => {
    if (s.upNext !== prev.upNext) later();
  });
  const unsettings = useSettingsStore.subscribe((s, prev) => {
    if (s.autoDownloadCount !== prev.autoDownloadCount || s.downloadsWifiOnly !== prev.downloadsWifiOnly) later();
  });
  const hourly = setInterval(() => void syncDownloads(), 60 * 60 * 1000);
  later();
  return () => {
    if (timer) clearTimeout(timer);
    clearInterval(hourly);
    unsubscribe();
    unsettings();
  };
}
