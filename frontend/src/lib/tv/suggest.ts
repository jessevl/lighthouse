/**
 * @file suggest.ts
 * @description What the TV offers before a channel is picked: a greeting for the time of day and three channels to
 * start with, chosen by the hour (the news in the morning, something to learn from in the day, nature and history in
 * the evening, the slow and cosy shelf at night), preferring channels whose guide has something on now. The pick turns
 * with the hour, not with every visit, so the screen does not reshuffle while it is looked at.
 * Used by: components/tv/TvView.
 */
import type { TvChannel, TvGuide } from '@/types/api';
import { ordered } from './lineup';

export type DayPart = 'morning' | 'day' | 'evening' | 'night';

export function dayPartOf(d: Date): DayPart {
  const h = d.getHours();
  if (h >= 5 && h < 11) return 'morning';
  if (h >= 11 && h < 17) return 'day';
  if (h >= 17 && h < 22) return 'evening';
  return 'night';
}

export const GREETINGS: Record<DayPart, { hello: string; mood: string }> = {
  morning: { hello: 'Good morning', mood: 'The news, or something gentle to wake up to.' },
  day: { hello: 'Good afternoon', mood: 'Something to learn about, or somewhere to go.' },
  evening: { hello: 'Good evening', mood: 'Something calm for the evening.' },
  night: { hello: 'Quiet hours', mood: 'Something slow before bed. The sleep timer turns it off for you.' },
};

const PREFER: Record<DayPart, TvChannel['group'][]> = {
  morning: ['news', 'nature', 'knowledge'],
  day: ['knowledge', 'nature', 'travel'],
  evening: ['nature', 'concerts', 'cosy'],
  night: ['cosy', 'cosy', 'nature'],
};

/** Three channels for this part of the day; `seed` (the hour) turns the choice within a shelf. */
export function suggestionsOf(channels: readonly TvChannel[], guide: TvGuide | null, part: DayPart, seed: number, at: number): TvChannel[] {
  const all = ordered(channels);
  const onNow = (c: TvChannel) => !!guide?.programmes[c.id]?.some((p) => p.start <= at && at < p.stop);
  const out: TvChannel[] = [];
  for (const group of PREFER[part]) {
    const shelf = all.filter((c) => c.group === group && !out.includes(c));
    if (!shelf.length) continue;
    const listed = shelf.filter(onNow);
    const from = listed.length ? listed : shelf;
    out.push(from[seed % from.length]);
  }
  // A short lineup: fill from the rest.
  for (const c of all) {
    if (out.length >= 3) break;
    if (!out.includes(c)) out.push(c);
  }
  return out.slice(0, 3);
}
