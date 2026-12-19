/**
 * @file reading-week.ts
 * @description Measured reading time per local day, kept 14 days on this device. No backend, no streak: it only adds up what the reading clock saw.
 * Used by: lib/reading-activity (writes), components/ui/ReadingWeekCard (reads).
 */
import { useEffect, useState } from 'react';
import { KEYS } from './storage-keys';
import { localDateKey } from './read-today';

export const READING_WEEK_CHANGED = 'lighthouse:reading-week-changed';
export const KEEP_DAYS = 14;

export interface DayTotals {
  /** Active reading time in milliseconds. */
  ms: number;
  stories: number;
  chapters: number;
  issues: number;
}

export type WeekData = Record<string, DayTotals>;

export const emptyDay = (): DayTotals => ({ ms: 0, stories: 0, chapters: 0, issues: 0 });

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** The local date key `back` days before `now` (0 is today). Steps by calendar day, so a DST change cannot skip one. */
export function dayKeyBack(now: Date, back: number): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, 12);
  return localDateKey(d);
}

/** Drop days older than KEEP_DAYS and anything malformed. */
export function pruneWeek(data: WeekData, now: Date = new Date()): WeekData {
  const keep = new Set(Array.from({ length: KEEP_DAYS }, (_, i) => dayKeyBack(now, i)));
  const out: WeekData = {};
  for (const [key, day] of Object.entries(data)) {
    if (!keep.has(key) || !day || typeof day !== 'object') continue;
    out[key] = { ms: num(day.ms), stories: num(day.stories), chapters: num(day.chapters), issues: num(day.issues) };
  }
  return out;
}

export function loadWeek(now: Date = new Date()): WeekData {
  try {
    const raw = localStorage.getItem(KEYS.readingWeek);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return pruneWeek(parsed as WeekData, now);
  } catch {
    return {};
  }
}

function saveWeek(data: WeekData): void {
  try {
    localStorage.setItem(KEYS.readingWeek, JSON.stringify(data));
  } catch {
    /* storage full or blocked: the week is cosmetic */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(READING_WEEK_CHANGED));
}

/** Add to today's totals. Returns the new week. */
export function addToDay(delta: Partial<DayTotals>, now: Date = new Date()): WeekData {
  const data = loadWeek(now);
  const key = localDateKey(now);
  const day = data[key] ?? emptyDay();
  data[key] = {
    ms: day.ms + num(delta.ms),
    stories: day.stories + num(delta.stories),
    chapters: day.chapters + num(delta.chapters),
    issues: day.issues + num(delta.issues),
  };
  saveWeek(data);
  return data;
}

export interface WeekBar {
  key: string;
  ms: number;
  isToday: boolean;
  /** 0 to 1 against the busiest day; 0 for a day with nothing. */
  fraction: number;
}

export interface WeekSummary {
  bars: WeekBar[];
  totalMs: number;
  stories: number;
  chapters: number;
  issues: number;
}

/** The last 7 days ending today, oldest first, with the week's totals. */
export function summariseWeek(data: WeekData, now: Date = new Date()): WeekSummary {
  const days = Array.from({ length: 7 }, (_, i) => {
    const key = dayKeyBack(now, 6 - i);
    return { key, day: data[key] ?? emptyDay(), isToday: i === 6 };
  });
  const max = Math.max(0, ...days.map((d) => d.day.ms));
  return {
    bars: days.map((d) => ({ key: d.key, ms: d.day.ms, isToday: d.isToday, fraction: max > 0 ? d.day.ms / max : 0 })),
    totalMs: days.reduce((sum, d) => sum + d.day.ms, 0),
    stories: days.reduce((sum, d) => sum + d.day.stories, 0),
    chapters: days.reduce((sum, d) => sum + d.day.chapters, 0),
    issues: days.reduce((sum, d) => sum + d.day.issues, 0),
  };
}

/** "3 h 20 m", "45 m", "0 m": whole minutes, rounded down, hours only when there are some. */
export function formatActive(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h ${m} m` : `${m} m`;
}

/** "42 stories · 3 chapters · 1 issue"; the kinds with nothing are left out, and an empty week says so. */
export function formatCounts(s: Pick<WeekSummary, 'stories' | 'chapters' | 'issues'>): string {
  const parts: string[] = [];
  if (s.stories > 0) parts.push(`${s.stories} ${s.stories === 1 ? 'story' : 'stories'}`);
  if (s.chapters > 0) parts.push(`${s.chapters} ${s.chapters === 1 ? 'chapter' : 'chapters'}`);
  if (s.issues > 0) parts.push(`${s.issues} ${s.issues === 1 ? 'issue' : 'issues'}`);
  return parts.length > 0 ? parts.join(' · ') : 'Nothing read yet this week';
}

export function useReadingWeek(): WeekSummary {
  const [summary, setSummary] = useState(() => summariseWeek(loadWeek()));
  useEffect(() => {
    const update = () => setSummary(summariseWeek(loadWeek()));
    update();
    window.addEventListener(READING_WEEK_CHANGED, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(READING_WEEK_CHANGED, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return summary;
}
