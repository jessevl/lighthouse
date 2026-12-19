/**
 * @file local.ts
 * @description What the player keeps on this device under KEYS.player: the item it last loaded (so the band comes back after a reload, paused), the positions this device reached (the newest of these and the server's wins), and the episodes downloaded here with the facts the cleanup needs (and the ones whose download was removed by hand, so Up next does not fetch them again). Plain JSON with a size cap; a corrupt value reads as empty.
 * Used by: lib/player/controller, lib/player/downloads.
 */
import { KEYS } from '@/lib/storage-keys';
import type { QueueItem } from '@/types/api';

export interface LastLoaded {
  item: QueueItem;
  position: number;
  duration: number;
  rate: number;
  /** When it was last kept (ms): on load, every 15 s while it plays, and on pause. A reload brings it back only when this is recent. */
  at?: number;
}

/** A download made on this device. */
export interface DownloadRecord {
  entry_id: string;
  feed_id: string;
  /** Published time (ms) of the episode, to know the latest two of a show. */
  published: number;
  /** When it was played to the end (ms), once it was. */
  playedAt: number | null;
  /** Asked for by hand: kept whatever the show's rule says. */
  manual: boolean;
  /** When it was first seen out of Up next without being played (ms); null while it waits there. */
  leftAt?: number | null;
}

export interface PlayerLocal {
  last: LastLoaded | null;
  /** entry id -> seconds reached, the length, and when (ms). */
  positions: Record<string, { s: number; d: number; at: number }>;
  /** enclosure id -> record. */
  downloads: Record<string, DownloadRecord>;
  /** The "video pauses in the background" notice was shown once. */
  toldBackground: boolean;
  /** The desktop band is folded into its small pill. */
  minimised?: boolean;
  /** Where a video shows away from its page: the floating window or the band's bar (lib/player/dock). */
  videoDock?: 'float' | 'bar';
  /** The corner the floating window sits in. */
  floatCorner?: 'tl' | 'tr' | 'bl' | 'br';
  /** Entry ids whose download was removed by hand while they wait in Up next: the automatic downloads leave them alone. */
  declined?: string[];
  /** Seconds trim silence saved: in all, and per episode (the newest MAX_SAVED_EPISODES). */
  saved?: { total: number; byEntry: Record<string, number> };
}

const EMPTY: PlayerLocal = { last: null, positions: {}, downloads: {}, toldBackground: false };
const MAX_POSITIONS = 200;
export const MAX_DECLINED = 100;
export const MAX_SAVED_EPISODES = 200;

let cache: PlayerLocal | null = null;

export function readLocal(): PlayerLocal {
  if (cache) return cache;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEYS.player) : null;
    const parsed = raw ? (JSON.parse(raw) as Partial<PlayerLocal>) : {};
    cache = {
      last: parsed.last && parsed.last.item ? parsed.last : null,
      positions: parsed.positions && typeof parsed.positions === 'object' ? parsed.positions : {},
      downloads: parsed.downloads && typeof parsed.downloads === 'object' ? parsed.downloads : {},
      toldBackground: !!parsed.toldBackground,
      minimised: !!parsed.minimised,
      videoDock: parsed.videoDock === 'bar' ? 'bar' : 'float',
      floatCorner: parsed.floatCorner === 'tl' || parsed.floatCorner === 'tr' || parsed.floatCorner === 'bl' ? parsed.floatCorner : 'br',
      saved: parsed.saved && typeof parsed.saved.total === 'number' ? { total: parsed.saved.total, byEntry: parsed.saved.byEntry ?? {} } : { total: 0, byEntry: {} },
      declined: Array.isArray(parsed.declined) ? parsed.declined.filter((id): id is string => typeof id === 'string').slice(-MAX_DECLINED) : [],
    };
  } catch {
    cache = { ...EMPTY, positions: {}, downloads: {} };
  }
  return cache;
}

export function writeLocal(patch: Partial<PlayerLocal>): void {
  const next = { ...readLocal(), ...patch };
  // Keep the newest positions only.
  const ids = Object.keys(next.positions);
  if (ids.length > MAX_POSITIONS) {
    const keep = ids.sort((a, b) => next.positions[b].at - next.positions[a].at).slice(0, MAX_POSITIONS);
    next.positions = Object.fromEntries(keep.map((id) => [id, next.positions[id]]));
  }
  cache = next;
  try {
    localStorage.setItem(KEYS.player, JSON.stringify(next));
  } catch {
    /* storage full or blocked: the player works without it */
  }
}

export function rememberPosition(entryId: string, seconds: number, duration: number, at: number = Date.now()): void {
  const positions = { ...readLocal().positions, [entryId]: { s: seconds, d: duration, at } };
  writeLocal({ positions });
}

/** Test hook: forget the in-memory copy. */
export function resetLocalCache(): void {
  cache = null;
}
