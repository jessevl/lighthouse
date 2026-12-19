/**
 * @file story-progress.ts
 * @description Per-device reading progress of the last 50 stories, for Continue and the progress rings.
 * Started at 5 % or more, finished at 95 % or more (or when the next-story card is reached).
 * Handoff: a save is also handed to a sink (lib/handoff sends it to the server), and what another device saved comes back as
 * `remote`, merged by mergeRemote.
 * Used by: ArticleReader (saves), the front page and Continue (read), lib/handoff.
 */
import { useEffect, useState } from 'react';
import { KEYS } from './storage-keys';

export const STORY_PROGRESS_CHANGED = 'lighthouse:story-progress-changed';
export const STORY_PROGRESS_LIMIT = 50;
export const STARTED_AT = 0.05;
export const FINISHED_AT = 0.95;

/** Where another device stopped: its name, when (server ms), how far, and the paragraph if it said. */
export interface RemoteProgress {
  deviceName: string;
  at: number;
  fraction: number;
  paragraph: number | null;
}

export interface StoryProgress {
  id: string;
  fraction: number;
  updatedAt: number;
  title: string;
  feedId: string | null;
  feedTitle: string;
  readingTime: number | null;
  /** Index of the first block in view when this was saved. */
  paragraph?: number | null;
  remote?: RemoteProgress;
}

/** What the sink hears on every save. */
export interface ProgressSave {
  id: string;
  fraction: number;
  paragraph: number | null;
  at: number;
}

let sink: ((save: ProgressSave) => void) | null = null;
/** lib/handoff registers itself here, so this module stays free of the network. */
export function setProgressSink(next: ((save: ProgressSave) => void) | null): void {
  sink = next;
}

/** The parts of an entry the record keeps, so Continue can draw a row without fetching it. */
export interface StoryProgressEntry {
  id: string;
  title: string;
  feed_id?: string | null;
  feed?: { id?: string; title?: string } | null;
  reading_time?: number | null;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function load(): StoryProgress[] {
  try {
    const raw = localStorage.getItem(KEYS.storyProgress);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((r): r is StoryProgress => (
      r && typeof r.id === 'string' && typeof r.fraction === 'number' && typeof r.updatedAt === 'number'
    ));
  } catch {
    return [];
  }
}

const lastActivity = (r: StoryProgress) => Math.max(r.updatedAt, r.remote?.at ?? 0);

function store(records: StoryProgress[]): void {
  const newest = [...records].sort((a, b) => lastActivity(b) - lastActivity(a)).slice(0, STORY_PROGRESS_LIMIT);
  try {
    localStorage.setItem(KEYS.storyProgress, JSON.stringify(newest));
  } catch {
    /* storage full or blocked: progress is cosmetic */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(STORY_PROGRESS_CHANGED));
}

export function saveStoryProgress(
  entry: StoryProgressEntry,
  fraction: number,
  now: number = Date.now(),
  paragraph?: number | null,
): void {
  const records = load();
  const before = records.find((r) => r.id === entry.id);
  const next: StoryProgress = {
    id: entry.id,
    fraction: clamp01(fraction),
    updatedAt: now,
    title: entry.title,
    feedId: entry.feed?.id ?? entry.feed_id ?? null,
    feedTitle: entry.feed?.title ?? '',
    readingTime: entry.reading_time ?? null,
    ...(paragraph != null ? { paragraph } : {}),
    ...(before?.remote ? { remote: before.remote } : {}),
  };
  store([next, ...records.filter((r) => r.id !== entry.id)]);
  sink?.({ id: entry.id, fraction: next.fraction, paragraph: paragraph ?? null, at: now });
}

/** Every kept record (the last 50 stories), for the per-feed finish rates of Today ranking. */
export const allStoryProgress = (): StoryProgress[] => load();

export function getStoryProgress(id: string): StoryProgress | null {
  return load().find((r) => r.id === id) ?? null;
}

export const isStarted = (r: StoryProgress) => r.fraction >= STARTED_AT && r.fraction < FINISHED_AT;
export const isFinished = (r: StoryProgress) => r.fraction >= FINISHED_AT;

/** Stories begun but not finished, latest activity first. */
export function startedStories(limit: number = STORY_PROGRESS_LIMIT): StoryProgress[] {
  return load().filter(isStarted).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
}

export function markStoryFinished(id: string, now: number = Date.now()): void {
  const records = load();
  const found = records.find((r) => r.id === id);
  if (!found) return;
  store([{ ...found, fraction: 1, updatedAt: now }, ...records.filter((r) => r.id !== id)]);
}

export function useStoryProgress(id: string | null | undefined): StoryProgress | null {
  const [progress, setProgress] = useState<StoryProgress | null>(() => (id == null ? null : getStoryProgress(id)));
  useEffect(() => {
    const update = () => setProgress(id == null ? null : getStoryProgress(id));
    update();
    window.addEventListener(STORY_PROGRESS_CHANGED, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(STORY_PROGRESS_CHANGED, update);
      window.removeEventListener('storage', update);
    };
  }, [id]);
  return progress;
}

/**
 * Pure: fold what the server holds into the local records. Only other devices count (our own writes are already here), and a record
 * replaces the one before it only if it is newer. A story this device never opened gets an empty record, so Continue can offer it.
 */
export function mergeRemote(
  records: StoryProgress[],
  remote: { entry_id: string; fraction: number; paragraph: number | null; device_id: string | null; device_name: string | null; updated_at: number }[],
  deviceId: string,
): StoryProgress[] {
  const byId = new Map(records.map((r) => [r.id, r] as const));
  for (const rec of remote) {
    if (rec.device_id === deviceId) continue;
    const known = byId.get(rec.entry_id);
    if (known?.remote && known.remote.at >= rec.updated_at) continue;
    const incoming: RemoteProgress = {
      deviceName: rec.device_name || 'another device',
      at: rec.updated_at,
      fraction: clamp01(rec.fraction),
      paragraph: rec.paragraph,
    };
    byId.set(rec.entry_id, known
      ? { ...known, remote: incoming }
      : { id: rec.entry_id, fraction: 0, updatedAt: 0, title: '', feedId: null, feedTitle: '', readingTime: null, remote: incoming });
  }
  return [...byId.values()];
}

/** Save what a pull brought. Returns whether anything changed. */
export function applyRemoteProgress(remote: Parameters<typeof mergeRemote>[1], deviceId: string): boolean {
  const before = load();
  const after = mergeRemote(before, remote, deviceId);
  const changed = after.length !== before.length || after.some((r, i) => r !== before[i]);
  if (changed) store(after);
  return changed;
}

/** A started story as Continue sees it: whichever device moved last decides how far it is. `elsewhere` names that device. */
export interface ContinueStory extends StoryProgress {
  elsewhere?: string;
}

export function continueStories(limit: number = STORY_PROGRESS_LIMIT): ContinueStory[] {
  const out: ContinueStory[] = [];
  for (const r of load()) {
    const remote = r.remote && r.remote.at > r.updatedAt ? r.remote : null;
    const fraction = remote ? remote.fraction : r.fraction;
    if (fraction < STARTED_AT || fraction >= FINISHED_AT) continue;
    out.push(remote ? { ...r, fraction, updatedAt: remote.at, elsewhere: remote.deviceName } : r);
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
}
