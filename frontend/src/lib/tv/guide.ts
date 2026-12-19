/**
 * @file guide.ts
 * @description The TV guide's pure rules: what is on a channel now, next and after that; how far into the programme
 * now is and how long is left; and the times as the app writes them (24 hour clock, "13:00–14:00").
 * Used by: components/tv.
 */
import type { TvProgramme } from '@/types/api';

export interface NowNext {
  now: TvProgramme | null;
  next: TvProgramme | null;
  later: TvProgramme | null;
}

/** The programme on at `at`, the one after it and the one after that (from the first to come when nothing is on). */
export function nowNext(list: readonly TvProgramme[] | undefined, at: number): NowNext {
  if (!list?.length) return { now: null, next: null, later: null };
  const i = list.findIndex((p) => p.start <= at && at < p.stop);
  if (i >= 0) return { now: list[i], next: list[i + 1] ?? null, later: list[i + 2] ?? null };
  const j = list.findIndex((p) => p.start > at);
  return j >= 0 ? { now: null, next: list[j], later: list[j + 1] ?? null } : { now: null, next: null, later: null };
}

/** How far through the programme `at` is, 0 to 1. */
export function progressOf(p: TvProgramme, at: number): number {
  const span = p.stop - p.start;
  return span > 0 ? Math.min(1, Math.max(0, (at - p.start) / span)) : 0;
}

/** "25 min left", "1 h 10 min left", "Ending". */
export function leftText(p: TvProgramme, at: number): string {
  const mins = Math.ceil((p.stop - at) / 60_000);
  if (mins <= 1) return 'Ending';
  if (mins < 60) return `${mins} min left`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min left` : `${h} h left`;
}

import { clockOf } from '@/lib/clock';

export { clockOf };

/** "13:00–14:00". */
export const spanOf = (p: TvProgramme): string => `${clockOf(p.start)}–${clockOf(p.stop)}`;

/** The line under a title: the episode's own name and number, when the guide gives them and they add something. */
export function detailOf(p: TvProgramme): string {
  const parts = [p.subtitle && p.subtitle !== p.title ? p.subtitle : '', p.episode ?? ''].filter(Boolean);
  return parts.join(' · ');
}
