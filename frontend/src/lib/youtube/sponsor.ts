/**
 * @file sponsor.ts
 * @description Sponsor skipping, the decisions only (pure). Given the segments SponsorBlock knows for a video and where the playhead is, which segment (if any) should be skipped now; how much sponsor time there is; the words for what is skipped (`skipHint`); and the cached, throttled lookups the tiles and the engine share (errors read as "no segments").
 * Used by: lib/youtube/engine, components/watch (tiles, scrubber, ChannelPage).
 */
import { api } from '@/api/client';
import type { FeedMediaRules, SponsorSegment } from '@/types/api';

/** A segment shorter than this is not worth a jump. */
export const MIN_SKIP_SECONDS = 1;
/** The playhead must be at least this far from a segment's end for a skip to make sense. */
const END_MARGIN = 0.4;

export const segmentKey = (s: Pick<SponsorSegment, 'start' | 'end'>): string => `${s.start.toFixed(2)}-${s.end.toFixed(2)}`;

/** The SponsorBlock categories Settings, Listen and Watch offers, in the words a hint uses ("interaction" is SponsorBlock's name for reminders to subscribe). */
const CATEGORY_WORDS: ReadonlyArray<[string, string]> = [
  ['sponsor', 'sponsors'],
  ['selfpromo', 'self-promotion'],
  ['interaction', 'reminders to subscribe'],
];

/**
 * A channel's Skip sponsors hint, naming what is skipped: the categories ticked in Settings, in Settings' order
 * ("Skips sponsors, self-promotion and reminders to subscribe, with Undo."). With none ticked the API answers with its default, sponsors.
 */
export function skipHint(categories: readonly string[]): string {
  const words = CATEGORY_WORDS.filter(([id]) => categories.includes(id)).map(([, word]) => word);
  const named = words.length ? words : ['sponsors'];
  const list = named.length === 1 ? named[0] : `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`;
  return `Skips ${list}, with Undo.`;
}

/** Sorted, clamped to the video, and without nonsense; categories not asked for are dropped when `categories` is given. */
export function normalizeSegments(raw: SponsorSegment[], duration = 0, categories?: readonly string[]): SponsorSegment[] {
  const out: SponsorSegment[] = [];
  for (const s of raw) {
    if (!s || !Number.isFinite(s.start) || !Number.isFinite(s.end)) continue;
    if (categories && categories.length && !categories.includes(s.category)) continue;
    const start = Math.max(0, s.start);
    const end = duration > 0 ? Math.min(duration, s.end) : s.end;
    if (end - start < MIN_SKIP_SECONDS) continue;
    out.push({ start, end, category: s.category });
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Overlapping and touching segments joined, so a stretch is counted once. */
export function mergeSegments(segments: SponsorSegment[]): { start: number; end: number }[] {
  const merged: { start: number; end: number }[] = [];
  for (const s of [...segments].sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else merged.push({ start: s.start, end: s.end });
  }
  return merged;
}

/** Seconds of sponsor in a video, overlaps counted once. */
export function sponsorSeconds(segments: SponsorSegment[]): number {
  return mergeSegments(segments).reduce((sum, s) => sum + (s.end - s.start), 0);
}

/**
 * The segment to skip right now, or null. The playhead is inside the segment (not in its last fraction of a second), and the segment has not been skipped or undone already (`done`). Of several overlapping segments the one that reaches furthest wins, so one jump clears the stretch.
 */
export function findSkip(segments: readonly SponsorSegment[], position: number, done: ReadonlySet<string>): SponsorSegment | null {
  let best: SponsorSegment | null = null;
  for (const s of segments) {
    if (position < s.start || position >= s.end - END_MARGIN) continue;
    if (done.has(segmentKey(s))) continue;
    if (!best || s.end > best.end) best = s;
  }
  return best;
}

/** The toast: "Skipped a 1 min 20 s sponsor". */
export function skipMessage(seconds: number): string {
  const total = Math.max(1, Math.round(seconds));
  if (total < 60) return `Skipped a ${total} s sponsor`;
  const min = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `Skipped a ${min} min sponsor` : `Skipped a ${min} min ${rest} s sponsor`;
}

// ─── Cached lookups ──────────────────────────────────────────────

const DEFAULT_RULES: Pick<FeedMediaRules, 'skip_sponsors' | 'speed' | 'allow_shorts' | 'arrival'> = { skip_sponsors: true, speed: 1, allow_shorts: false, arrival: 'new' };

const rulesCache = new Map<string, Promise<FeedMediaRules | typeof DEFAULT_RULES>>();
const segmentCache = new Map<string, Promise<SponsorSegment[]>>();

/** A channel's rules, asked for once per channel. Errors read as the defaults (and are asked again next time). */
export function getChannelRules(feedId: string): Promise<FeedMediaRules | typeof DEFAULT_RULES> {
  const known = rulesCache.get(feedId);
  if (known) return known;
  const p = api
    .getFeedMedia(feedId)
    .catch(() => {
      rulesCache.delete(feedId);
      return DEFAULT_RULES;
    });
  rulesCache.set(feedId, p);
  return p;
}

/** The channel page changed a rule: keep the cache in step. */
export function setCachedRules(feedId: string, rules: FeedMediaRules): void {
  rulesCache.set(feedId, Promise.resolve(rules));
}

const MAX_PARALLEL = 3;
let running = 0;
const waiting: (() => void)[] = [];

function slot<T>(job: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      running += 1;
      job()
        .then(resolve, reject)
        .finally(() => {
          running -= 1;
          waiting.shift()?.();
        });
    };
    if (running < MAX_PARALLEL) run();
    else waiting.push(run);
  });
}

/** SponsorBlock segments for a video, a few lookups at a time, cached. Errors read as no segments. */
export function getSegments(videoId: string, categories: readonly string[]): Promise<SponsorSegment[]> {
  const key = `${videoId}:${[...categories].sort().join(',')}`;
  const known = segmentCache.get(key);
  if (known) return known;
  const p = slot(() => api.getSponsorSegments(videoId, [...categories])).then(
    (list) => normalizeSegments(Array.isArray(list) ? list : [], 0, categories),
    () => {
      segmentCache.delete(key);
      return [] as SponsorSegment[];
    },
  );
  segmentCache.set(key, p);
  return p;
}
