/**
 * @file model.ts
 * @description The pure arithmetic of Listen: honest time left at a show's speed, when Up next ends, the Today / Yesterday / This week groups of New, and a show's cadence from its episode dates. No React, no store, so each rule is tested on its own.
 * Used by: UpNext, NewView, ShowPage, ListenPane and their tests.
 */
import { isTempId } from '@/lib/temp-id';
import { formatDuration } from '@/lib/format-duration';
import { listenMinutes } from '@/lib/listen-time';
import type { Entry, QueueItem } from '@/types/api';

const DAY_MS = 86_400_000;

/** "25 min", "1 h 4 min", "2 h". Whole minutes, rounded up so "left" never undersells. */
export function formatSpan(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 min';
  return formatDuration(seconds / 60);
}

/** Seconds of listening left in an episode at `speed`: the length minus where you are, over the speed. Zero when the length is unknown. */
export function secondsLeft(duration: number, position: number, speed: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const rate = speed > 0 ? speed : 1;
  return Math.max(0, duration - Math.max(0, position || 0)) / rate;
}

/** The length of one Up next item in seconds at the speed its show plays at. Stories are read aloud at the voice's pace. */
export function itemSeconds(item: QueueItem, speedOf: (feedId: string) => number): number {
  const entry = item.entry;
  if (!entry) return 0;
  if (item.kind === 'story') return listenMinutes(entry.reading_time || 1) * 60;
  return secondsLeft(entry.duration ?? 0, entry.progress?.seconds ?? 0, speedOf(entry.feed_id));
}

/** What a row says on the right: "25 min left" once started, otherwise the plain length. Empty when nothing is known. */
export function timeLeftLabel(seconds: number, started: boolean): string {
  if (seconds <= 0) return '';
  return started ? `${formatSpan(seconds)} left` : formatSpan(seconds);
}

const pad = (n: number) => String(n).padStart(2, '0');

const startOfDay = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** Whole calendar days between `ms` and `now` (0 = today). */
export function daysAgo(ms: number, now: number): number {
  return Math.max(0, Math.round((startOfDay(now) - startOfDay(ms)) / DAY_MS));
}

/** "21:40": the clock time Up next runs out when nothing is paused; "00:30 tomorrow" past midnight. */
export function endsAround(now: number, totalSeconds: number): string {
  const end = now + Math.max(0, totalSeconds) * 1000;
  const date = new Date(end);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const ahead = Math.round((startOfDay(end) - startOfDay(now)) / DAY_MS);
  return ahead <= 0 ? time : ahead === 1 ? `${time} tomorrow` : `${time} in ${ahead} days`;
}

export type DayGroupLabel = 'Today' | 'Yesterday' | 'This week' | 'Earlier';

export interface DayGroup<T> {
  label: DayGroupLabel;
  items: T[];
}

/** New's groups: today, yesterday, the rest of the last week, then anything older. Newest first inside each; empty groups are left out. */
export function groupByDay<T>(items: readonly T[], at: (item: T) => number, now: number): DayGroup<T>[] {
  const order: DayGroupLabel[] = ['Today', 'Yesterday', 'This week', 'Earlier'];
  const buckets: Record<DayGroupLabel, T[]> = { Today: [], Yesterday: [], 'This week': [], Earlier: [] };
  for (const item of [...items].sort((a, b) => at(b) - at(a))) {
    const days = daysAgo(at(item), now);
    buckets[days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? 'This week' : 'Earlier'].push(item);
  }
  return order.filter((l) => buckets[l].length > 0).map((label) => ({ label, items: buckets[label] }));
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "21 Oct". */
export function shortDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** An episode's date: "21 Oct" this year, "21 Oct 2024" before. */
export function episodeDate(ms: number, now: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  return d.getFullYear() === new Date(now).getFullYear() ? shortDate(ms) : `${shortDate(ms)} ${d.getFullYear()}`;
}

/** The plain text of an episode's notes, for a row's description: tags out, the common entities read, white space folded, cut at `max` characters. */
export function plainNotes(html: string | undefined, max = 220): string {
  const text = (html || '')
    .replace(/<(br|\/p|\/div|\/li|hr)[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 3).trimEnd()}…` : text;
}

/** How long ago an episode came, as a row says it: "Tuesday", "last week", "21 Oct". */
export function whenLabel(ms: number, now: number): string {
  const days = daysAgo(ms, now);
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return WEEKDAYS[new Date(ms).getDay()];
  if (days < 14) return 'last week';
  return shortDate(ms);
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** How often a show publishes, from the dates of its latest episodes (ms): "Every other Tuesday", "Daily". Empty with fewer than three dates. */
export function cadence(dates: readonly number[]): string {
  const recent = [...dates].sort((a, b) => b - a).slice(0, 12);
  if (recent.length < 3) return '';
  const gaps: number[] = [];
  for (let i = 0; i < recent.length - 1; i += 1) gaps.push((recent[i] - recent[i + 1]) / DAY_MS);
  const gap = median(gaps);
  const counts = new Map<number, number>();
  for (const d of recent) counts.set(new Date(d).getDay(), (counts.get(new Date(d).getDay()) ?? 0) + 1);
  const [day, hits] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const weekday = hits / recent.length >= 0.6 ? WEEKDAYS[day] : null;
  if (gap <= 1.5) return 'Daily';
  if (gap <= 5.5) return 'Every few days';
  if (gap <= 8.5) return weekday ? `Every ${weekday}` : 'Weekly';
  if (gap < 12) return `About every ${Math.round(gap)} days`;
  if (gap <= 16) return weekday ? `Every other ${weekday}` : 'Every other week';
  if (gap >= 25 && gap <= 35) return 'Monthly';
  return `About every ${Math.round(gap)} days`;
}

/** "about 50 min": the typical length, rounded to five minutes once it is ten or more. Empty when no length is known. */
export function typicalLength(durations: readonly number[]): string {
  const known = durations.filter((d) => d > 0);
  if (!known.length) return '';
  const minutes = Math.max(1, Math.round(median(known) / 60));
  return `about ${formatDuration(minutes >= 10 ? Math.round(minutes / 5) * 5 : minutes)}`;
}

/** The "m:ss" a skip stepper shows: 45 s is "0:45". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

/** A speed as the stepper shows it: 1.2×, 1×, 1.25×. */
export function speedLabel(speed: number): string {
  return `${Number(speed.toFixed(2))}×`;
}

/** One step of a stepper, clamped; rounds away float drift (1.2 + 0.05). */
export function stepValue(value: number, step: number, delta: 1 | -1, min: number, max: number): number {
  const next = Math.round((value + delta * step) / step) * step;
  return Math.min(max, Math.max(min, Number(next.toFixed(4))));
}

/** The date an entry arrived in New (ms), falling back to its publish time. */
export function arrivedAt(entry: Pick<Entry, 'arrived_at' | 'published_at'>): number {
  return entry.arrived_at ?? (Date.parse(entry.published_at) || 0);
}

/** "20 min ago", "3 h ago", "2 days ago". */
export function agoLabel(ms: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - ms) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

/** "48 MB", "1.2 GB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

/** The episode the radio desk speaks of: the one loaded in the player (playing or paused), else the first episode of Up next. */
export interface OnAir {
  entry: Entry;
  /** The queue item to play; undefined when it has no id on the server yet. */
  itemId: string | undefined;
  /** Loaded in the player, rather than only next in line. */
  loaded: boolean;
  playing: boolean;
  /** How far it has come, 0 to 1. */
  fraction: number;
  /** Seconds left at the speed it plays at (0 when the length is unknown). */
  left: number;
}

export function onAirOf(
  player: { item: QueueItem | null; entry: Entry | null; kind: string | null; playing: boolean; position: number; duration: number; rate: number },
  items: readonly QueueItem[],
  speedOf: (feedId: string) => number,
): OnAir | null {
  if (player.kind === 'episode' && player.entry && player.item) {
    const total = player.duration || player.entry.duration || 0;
    return {
      entry: player.entry,
      itemId: !isTempId(player.item.id) ? player.item.id : undefined,
      loaded: true,
      playing: player.playing,
      fraction: total > 0 ? Math.min(1, Math.max(0, player.position / total)) : 0,
      left: secondsLeft(total, player.position, player.rate),
    };
  }
  const first = items.find((i) => i.kind === 'episode' && i.entry);
  if (!first?.entry) return null;
  const total = first.entry.duration ?? 0;
  return {
    entry: first.entry,
    itemId: !isTempId(first.id) ? first.id : undefined,
    loaded: false,
    playing: false,
    fraction: first.entry.progress?.fraction ?? 0,
    left: itemSeconds(first, speedOf) || (total > 0 ? total : 0),
  };
}

/** The list under the Up next band: every row but the band's own item, which the band already shows. */
export function rowsBelowBand<T extends { id: string }>(ordered: readonly T[], bandId: string | undefined): T[] {
  return ordered.filter((i) => i.id !== bandId);
}

/** A reorder of the rows below the band, as the whole queue: the band's item goes back to the place it held. */
export function queueOrderWithBand(ordered: readonly { id: string }[], bandId: string | undefined, below: readonly string[]): string[] {
  const at = ordered.findIndex((i) => i.id === bandId);
  if (at < 0) return [...below];
  return [...below.slice(0, at), ordered[at].id, ...below.slice(at)];
}
