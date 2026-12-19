/**
 * @file read-today.ts
 * @description A per-device daily counter of stories read, for the "caught up" empty state.
 * The API keeps no read timestamp, so the count lives in localStorage as { date, count, lastAt } and resets when the local date changes. `lastAt` is when the last story was marked read ("the last one at 18:40").
 * Used by: stores/entries.ts (increments on unread -> read), components/entries/EntryList (reads the count and the time).
 */
import { KEYS } from './storage-keys';

const STORAGE_KEY = KEYS.readToday;

interface Stored {
  date: string;
  count: number;
  /** Epoch ms of the last story marked read; absent in some stored counts. */
  lastAt?: number;
}

/** Local calendar date as YYYY-MM-DD. */
export function localDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function load(): Stored | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Stored>;
    if (typeof parsed.date === 'string' && typeof parsed.count === 'number' && parsed.count >= 0) {
      return { date: parsed.date, count: parsed.count, lastAt: typeof parsed.lastAt === 'number' ? parsed.lastAt : undefined };
    }
  } catch {
    /* unreadable or unavailable storage counts as zero */
  }
  return null;
}

function store(value: Stored): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the count is cosmetic */
  }
}

/** Stories read today on this device. */
export function getReadToday(now: Date = new Date()): number {
  const stored = load();
  return stored && stored.date === localDateKey(now) ? stored.count : 0;
}

/** When the last story was marked read today (epoch ms), or null when unknown. */
export function getLastReadAt(now: Date = new Date()): number | null {
  const stored = load();
  return stored && stored.date === localDateKey(now) && stored.count > 0 && stored.lastAt ? stored.lastAt : null;
}

/** "18:40" in the reader's own clock. */
export function formatClock(epoch: number): string {
  const d = new Date(epoch);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Add `n` stories to today's count (rolls the counter over on a new day). Returns the new count. */
export function addReadToday(n: number = 1, now: Date = new Date()): number {
  if (!(n > 0)) return getReadToday(now);
  const next = getReadToday(now) + Math.floor(n);
  store({ date: localDateKey(now), count: next, lastAt: now.getTime() });
  return next;
}

/** Take `n` stories off today's count again (an undone Mark all read). Never below zero. */
export function subtractReadToday(n: number, now: Date = new Date()): number {
  const current = getReadToday(now);
  if (!(n > 0)) return current;
  const next = Math.max(0, current - Math.floor(n));
  store({ date: localDateKey(now), count: next, lastAt: getLastReadAt(now) ?? undefined });
  return next;
}
