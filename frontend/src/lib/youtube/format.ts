/**
 * @file format.ts
 * @description The small words Watch says, as pure functions: how long a sponsor was, how long a list runs, how much of a video is left, what was left out, and which day group a video belongs to.
 * Used by: components/watch, lib/youtube/engine.
 */

/** "45 s", "1 min", "1 min 20 s". Whole seconds in. */
export function formatSpan(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} s`;
  const min = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${min} min` : `${min} min ${rest} s`;
}

/** The tile's sponsor note: "40 s sponsor, skipped" or "1 min sponsor, skipped" (rounded to the minute from a minute up). */
export function sponsorNote(seconds: number): string {
  const total = Math.round(seconds);
  if (total < 1) return '';
  if (total < 60) return `${total} s sponsor, skipped`;
  return `${Math.round(total / 60)} min sponsor, skipped`;
}

/** "3 h 30 min", "45 min", "40 s": how long a list of videos runs. */
export function formatRuntime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} s`;
  const minutes = Math.round(total / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** "12 min left"; "" when the length is not known. Rounds up so it never undersells. */
export function timeLeft(duration: number, position: number): string {
  if (!(duration > 0)) return '';
  const left = Math.max(0, duration - Math.max(0, position));
  if (left < 60) return left < 1 ? '0 min left' : '1 min left';
  return `${formatRuntime(Math.ceil(left / 60) * 60)} left`;
}

/** "9 videos", "1 video". */
export function videoCount(n: number): string {
  return `${n} ${n === 1 ? 'video' : 'videos'}`;
}

/** "9 from 6 channels". */
export function fromChannels(videos: number, channels: number): string {
  return `${videos} from ${channels} ${channels === 1 ? 'channel' : 'channels'}`;
}

/** "Left out: 3 Shorts, 1 live stream"; "" when nothing was left out. */
export function leftOutText(shorts: number, live: number): string {
  const parts: string[] = [];
  if (shorts > 0) parts.push(`${shorts} ${shorts === 1 ? 'Short' : 'Shorts'}`);
  if (live > 0) parts.push(`${live} live ${live === 1 ? 'stream' : 'streams'}`);
  return parts.length ? `Left out: ${parts.join(', ')}` : '';
}

export type DayGroup = 'today' | 'yesterday' | 'week' | 'earlier';

export const DAY_GROUP_LABEL: Record<DayGroup, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  week: 'This week',
  earlier: 'Earlier',
};

const startOfDay = (ms: number): number => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Which group a video that arrived at `at` (ms) falls in, by local calendar days. */
export function dayGroup(at: number, now: number = Date.now()): DayGroup {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return 'week';
  return 'earlier';
}

/** Items in `order`, split into the day groups that have any (newest group first). */
export function groupByDay<T>(items: T[], at: (item: T) => number, now: number = Date.now()): { group: DayGroup; label: string; items: T[] }[] {
  const order: DayGroup[] = ['today', 'yesterday', 'week', 'earlier'];
  const buckets = new Map<DayGroup, T[]>();
  for (const item of items) {
    const g = dayGroup(at(item), now);
    const list = buckets.get(g);
    if (list) list.push(item);
    else buckets.set(g, [item]);
  }
  return order.flatMap((g) => {
    const list = buckets.get(g);
    return list ? [{ group: g, label: DAY_GROUP_LABEL[g], items: list }] : [];
  });
}

/** "1:12", "1:02:03": a position as a clock. */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", "3 weeks ago", "2 months ago", "1 year ago": when a video came out, as YouTube says it but calmer. */
export function agoText(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return '';
  const at = Date.parse(iso.includes('T') || iso.includes('Z') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (!Number.isFinite(at)) return '';
  const min = Math.max(0, Math.round((now - at) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  const w = Math.round(d / 7);
  if (d < 30) return w === 1 ? '1 week ago' : `${w} weeks ago`;
  const mo = Math.round(d / 30.44);
  if (mo < 12) return mo <= 1 ? '1 month ago' : `${mo} months ago`;
  const y = Math.round(d / 365.25);
  return y <= 1 ? '1 year ago' : `${y} years ago`;
}
