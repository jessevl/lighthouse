/**
 * @file season.ts
 * @description The season a picture is drawn in, from the date and the hemisphere. The hemisphere comes from the device's time zone (southern prefixes below), so a reader in Auckland sees spring in October. Pure: callers pass the date and the zone.
 *
 * Used by: components/pictures/LhClay (every picture's frame).
 */
import { seasonOf, type Season } from '@frameer/clay/visitors';

export type { Season };

/** Time zones in the southern hemisphere. A prefix matches every zone under it. */
const SOUTHERN_PREFIXES = [
  'Australia/',
  'Antarctica/',
  'Pacific/Auckland',
  'Pacific/Fiji',
  'Pacific/Chatham',
  'Pacific/Tongatapu',
  'Pacific/Apia',
  'America/Santiago',
  'America/Argentina/',
  'America/Sao_Paulo',
  'America/Lima',
  'America/La_Paz',
  'America/Asuncion',
  'America/Montevideo',
  'Africa/Johannesburg',
  'Africa/Maputo',
  'Africa/Windhoek',
  'Africa/Harare',
  'Africa/Lusaka',
  'Indian/Antananarivo',
  'Indian/Mauritius',
  'Indian/Reunion',
] as const;

export function isSouthern(timeZone: string): boolean {
  return SOUTHERN_PREFIXES.some((p) => timeZone === p || timeZone.startsWith(p));
}

/** The season of `date` (local month) for a time zone: the northern one, turned half a year in the south. */
export function seasonFor(date: Date, timeZone: string): Season {
  const month = date.getMonth();
  return seasonOf(isSouthern(timeZone) ? (month + 6) % 12 : month);
}

/** The season right now on this device. */
export function currentSeason(date: Date = new Date()): Season {
  let zone: string;
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    zone = '';
  }
  return seasonFor(date, zone);
}
