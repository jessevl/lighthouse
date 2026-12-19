/**
 * @file weekStacks.ts
 * @description The reading week as seven stacks of paper: a sheet for every six minutes read that day, today's top sheet marked, an empty day an outline, the day's letter under each. Built from the same bars as the reading-week card. Pure.
 *
 * Used by: components/edition/EndPage, components/pictures/scenes/weekStacks.
 */
import type { WeekBar } from '@/lib/reading-week';

/** Minutes of reading one sheet stands for. */
export const MINUTES_PER_SHEET = 6;
/** The most sheets a stack grows to, so a very long day does not leave the picture. */
export const SHEETS_MAX = 14;

export interface DayStack {
  sheets: number;
  today: boolean;
  /** The first letter of the weekday: M, T, W. */
  letter: string;
}

const LETTERS = 'SMTWTFS';

/** The weekday letter of a local date key (`YYYY-MM-DD`). */
export function dayLetter(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return LETTERS[new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12).getDay()] ?? '';
}

export function weekStacks(bars: readonly WeekBar[]): DayStack[] {
  return bars.map((b) => ({
    sheets: b.ms > 0 ? Math.min(SHEETS_MAX, Math.max(1, Math.round(b.ms / 60_000 / MINUTES_PER_SHEET))) : 0,
    today: b.isToday,
    letter: dayLetter(b.key),
  }));
}
