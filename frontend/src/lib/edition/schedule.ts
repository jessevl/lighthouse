/**
 * @file schedule.ts
 * @description How the edition's times and names read: a time on a 24 hour clock, the date of a period, the edition's name in the bar and the cover's masthead line. When an edition is bound is the server's (backend/internal/edition/schedule.go). Pure.
 * Used by: stores/edition, components/edition.
 */
import type { EditionKind } from './types';

const pad = (n: number) => String(n).padStart(2, '0');

/** "06:00": local time on a 24 hour clock. */
export function timeLabel(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The name in the bar: "Today", "Evening" or "The Weekend". */
export function editionName(kind: EditionKind | undefined): string {
  return kind === 'evening' ? 'Evening' : kind === 'weekend' ? 'The Weekend' : 'Today';
}

/** The cover's masthead line. */
export function mastheadLine(kind: EditionKind | undefined): string {
  return kind === 'evening' ? 'In this evening’s edition' : kind === 'weekend' ? 'In the weekend edition' : 'In today’s edition';
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "Monday 26 October" from a period (`YYYY-MM-DD`). An unreadable period comes back unchanged. */
export function dateLabel(period: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(period);
  if (!m) return period;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
