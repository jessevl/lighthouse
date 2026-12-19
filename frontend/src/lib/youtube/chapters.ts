/**
 * @file chapters.ts
 * @description Chapters, timestamps and speeds for the video page, as pure functions: the chapter list of a video (the server's, else the description's timestamps), which chapter the playhead is in, the timestamps inside a description, the speed steps, and the next video in a queue.
 * Used by: components/watch (video page), lib/youtube/engine.
 */
import type { Entry, QueueItem } from '@/types/api';

export interface VideoChapter {
  t: number;
  title: string;
}

const LINE = /^\s*[[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?\s*[-–—:|)]?\s*(.+?)\s*$/;

/** Chapter lines from a description: a line that starts with a timestamp, then the title. (lib/podcast-chapters skips every other line of a list, so this reads line by line.) */
export function descriptionChapters(html: string): VideoChapter[] {
  const text = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|div)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
  const out: VideoChapter[] = [];
  for (const line of text.split('\n')) {
    const m = LINE.exec(line);
    if (!m) continue;
    const t = parseClock(m[1]);
    if (t != null && m[2]) out.push({ t, title: m[2] });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** The chapters of a video: media_meta.chapters, else the timestamps in the description (a list of two or more, starting near 0:00). */
export function chaptersFor(entry: Pick<Entry, 'media_meta' | 'content'> | null | undefined): VideoChapter[] {
  if (!entry) return [];
  const fromMeta = entry.media_meta?.chapters;
  if (Array.isArray(fromMeta) && fromMeta.length > 0) {
    return [...fromMeta].filter((c) => Number.isFinite(c.t) && c.title).sort((a, b) => a.t - b.t);
  }
  if (!entry.content) return [];
  const found = descriptionChapters(entry.content);
  if (found.length < 2) return [];
  // YouTube needs the first chapter at 0:00; without one, add the opening as its own chapter.
  return found[0].t > 0 ? [{ t: 0, title: 'Intro' }, ...found] : found;
}

/** The index of the chapter the playhead is in, or -1 when there are none. */
export function chapterIndexAt(chapters: readonly VideoChapter[], position: number): number {
  let index = -1;
  for (let i = 0; i < chapters.length; i++) {
    if (chapters[i].t <= position + 0.25) index = i;
    else break;
  }
  return index;
}

export function chapterAt(chapters: readonly VideoChapter[], position: number): VideoChapter | null {
  const i = chapterIndexAt(chapters, position);
  return i >= 0 ? chapters[i] : null;
}

/** "1:12" or "1:02:03" as seconds; null when it is not a clock. */
export function parseClock(text: string): number | null {
  const m = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const h = m[1] ? Number(m[1]) : 0;
  const min = Number(m[2]);
  const s = Number(m[3]);
  if (s > 59 || (m[1] && min > 59)) return null;
  return h * 3600 + min * 60 + s;
}

export type TextPart = { text: string } | { t: number; label: string };

const STAMP = /(?<![\d:])(?:\d{1,2}:)?\d{1,2}:\d{2}(?![\d:])/g;

/** A line of description split into text and the timestamps in it. */
export function splitTimestamps(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(STAMP)) {
    const t = parseClock(m[0]);
    if (t == null) continue;
    const at = m.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at) });
    parts.push({ t, label: m[0] });
    last = at + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/** The speeds the keys step through. */
export const RATES: readonly number[] = [0.75, 1, 1.25, 1.5, 1.75, 2];

/** The next speed up (`1`) or down (`-1`) from `current`; stays at the ends. */
export function stepRate(current: number, direction: 1 | -1, rates: readonly number[] = RATES): number {
  if (direction === 1) return rates.find((r) => r > current + 1e-6) ?? rates[rates.length - 1];
  for (let i = rates.length - 1; i >= 0; i--) if (rates[i] < current - 1e-6) return rates[i];
  return rates[0];
}

/** The nearest speed the player offers to `wanted`. */
export function nearestRate(wanted: number, rates: readonly number[]): number {
  if (rates.length === 0) return wanted;
  return rates.reduce((best, r) => (Math.abs(r - wanted) < Math.abs(best - wanted) ? r : best));
}

/** "1×", "1.25×". */
export const rateLabel = (rate: number): string => `${Number(rate.toFixed(2))}×`;

/** The item after the one playing, or the first item that is not the one playing. */
export function nextInQueue(items: readonly QueueItem[], currentEntryId: string | null): QueueItem | null {
  const playable = items.filter((i) => i.kind === 'video' && i.entry);
  const at = playable.findIndex((i) => i.entry_id === currentEntryId);
  if (at >= 0) return playable[at + 1] ?? null;
  return playable[0] ?? null;
}

/** The video after `currentEntryId` in a Play all session list (the first when the current one is not in it), or null at the end. */
export function nextInSession(entries: readonly Entry[], currentEntryId: string | null): Entry | null {
  const at = entries.findIndex((e) => e.id === currentEntryId);
  return entries[at + 1] ?? null;
}

/** Where to start: the saved second, unless it is the very start or the very end. */
export function resumePoint(entry: Pick<Entry, 'progress' | 'duration'>): number {
  const p = entry.progress;
  if (!p) return 0;
  const seconds = p.seconds ?? (entry.duration && p.fraction ? p.fraction * entry.duration : 0);
  if (!(seconds > 5)) return 0;
  const duration = p.duration ?? entry.duration ?? 0;
  if (duration > 0 && (p.fraction >= 0.95 || seconds >= duration - 10)) return 0;
  return seconds;
}
