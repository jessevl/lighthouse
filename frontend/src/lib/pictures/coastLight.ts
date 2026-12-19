/**
 * @file coastLight.ts
 * @description The light the end page's coast is drawn in, and the calendar day it celebrates. The edition sets the light: an evening edition is drawn in evening light, and in night light once the clock is past 22:00 or before 05:00; morning and weekend editions follow the clock. The days are the first of winter (snow falls), midwinter (the solstice, 21 December in the north and 21 June in the south, one day either side) and New Year's Eve. Pure: callers pass the date and the time zone.
 *
 * Used by: components/pictures/scenes/coast (through Pictures' CoastCanvas).
 */
import { phaseOf, type Phase } from '@frameer/clay/clay';
import type { EditionKind } from '@/lib/edition/types';
import { isSouthern } from './season';

export type CoastDay = 'none' | 'firstsnow' | 'midwinter' | 'newyear';

export interface CoastLight {
  phase: Phase;
  day: CoastDay;
}

/** The part of the day an edition is drawn in. */
export function coastPhase(kind: EditionKind | undefined, hour: number): Phase {
  if (kind !== 'evening') return phaseOf(hour);
  return hour >= 22 || hour < 5 ? 'night' : 'evening';
}

/** The calendar day of `date` for a time zone: the first of winter, midwinter, New Year's Eve, or none. */
export function coastDay(date: Date, timeZone: string): CoastDay {
  const month = date.getMonth();
  const day = date.getDate();
  if (month === 11 && day === 31) return 'newyear';
  // Winter begins in December in the north and in June in the south.
  const winterMonth = isSouthern(timeZone) ? 5 : 11;
  if (month === winterMonth && day === 1) return 'firstsnow';
  if (month === winterMonth && day >= 20 && day <= 22) return 'midwinter';
  return 'none';
}

export function coastLight(kind: EditionKind | undefined, date: Date, timeZone: string): CoastLight {
  return { phase: coastPhase(kind, date.getHours() + date.getMinutes() / 60), day: coastDay(date, timeZone) };
}
