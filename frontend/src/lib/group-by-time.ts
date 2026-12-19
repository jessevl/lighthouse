/**
 * @file group-by-time.ts
 * @description The time groups of a Feeds list arranged as a front page: today's stories fall into Overnight (before 05:00), This morning, This afternoon (from 12:00) and This evening (from 17:00) by the local hour they were published; older ones into Yesterday, Earlier this week (since Monday), Last week and Older. Only non-empty groups come back, and each of today's groups says when its first story arrived ("since 07:00").
 * Groups run in the list's own direction: newest group first, unless the input runs oldest first (its first story is older than its last), then oldest group first. Input order is kept inside a group, so a sorted list reads in the same order with or without its headers.
 * Pure: the caller passes `now`.
 * Used by: lib/arrange.
 */

export type TimeGroupId =
  | 'evening'
  | 'afternoon'
  | 'morning'
  | 'overnight'
  | 'yesterday'
  | 'thisWeek'
  | 'lastWeek'
  | 'older';

export interface TimeGroup<T> {
  id: TimeGroupId;
  label: string;
  /** Earliest story time in the group; set for today's groups only. */
  since: Date | null;
  items: T[];
}

const ORDER: TimeGroupId[] = ['evening', 'afternoon', 'morning', 'overnight', 'yesterday', 'thisWeek', 'lastWeek', 'older'];

const LABEL: Record<TimeGroupId, string> = {
  evening: 'This evening',
  afternoon: 'This afternoon',
  morning: 'This morning',
  overnight: 'Overnight',
  yesterday: 'Yesterday',
  thisWeek: 'Earlier this week',
  lastWeek: 'Last week',
  older: 'Older',
};

const TODAY_IDS: ReadonlySet<TimeGroupId> = new Set(['evening', 'afternoon', 'morning', 'overnight']);

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

/** Monday 00:00 (local) of the week that holds `d`. */
function startOfWeek(d: Date): Date {
  const day = startOfDay(d);
  return addDays(day, -((day.getDay() + 6) % 7));
}

/** Which group a story published at `time` belongs to. */
export function groupIdFor(time: Date, now: Date): TimeGroupId {
  const today = startOfDay(now);
  if (time.getTime() >= today.getTime()) {
    const h = time.getHours();
    if (h < 5) return 'overnight';
    if (h < 12) return 'morning';
    if (h < 17) return 'afternoon';
    return 'evening';
  }
  if (time.getTime() >= addDays(today, -1).getTime()) return 'yesterday';
  const week = startOfWeek(now);
  if (time.getTime() >= week.getTime()) return 'thisWeek';
  if (time.getTime() >= addDays(week, -7).getTime()) return 'lastWeek';
  return 'older';
}

/** True when the list runs oldest first: its first story is older than its last. */
export function runsOldestFirst<T extends { published_at: string }>(items: T[]): boolean {
  if (items.length < 2) return false;
  return (Date.parse(items[0].published_at) || 0) < (Date.parse(items[items.length - 1].published_at) || 0);
}

export function groupByTime<T extends { published_at: string }>(items: T[], now: Date = new Date()): TimeGroup<T>[] {
  const buckets = new Map<TimeGroupId, TimeGroup<T>>();
  for (const item of items) {
    const time = new Date(item.published_at);
    const id = groupIdFor(time, now);
    let group = buckets.get(id);
    if (!group) {
      group = { id, label: LABEL[id], since: null, items: [] };
      buckets.set(id, group);
    }
    group.items.push(item);
    if (TODAY_IDS.has(id) && (!group.since || time.getTime() < group.since.getTime())) group.since = time;
  }
  const order = runsOldestFirst(items) ? [...ORDER].reverse() : ORDER;
  return order.map((id) => buckets.get(id)).filter((g): g is TimeGroup<T> => !!g);
}

/** "since 07:00": the 24 hour clock the rest of the app uses ("bound at 06:00", "Ends around 22:40"), whatever the browser's locale. */
export function sinceLabel(since: Date): string {
  return `since ${String(since.getHours()).padStart(2, '0')}:${String(since.getMinutes()).padStart(2, '0')}`;
}
