/**
 * @file colophon.ts
 * @description The words of the colophon, the end page of Today, pure: the title line ("Tuesday 27 October · Morning edition") and the line under it ("41 stories from 18 feeds · you read 12 in 48 min · next edition at 17:00").
 * Used by: components/edition/EndPage.
 */
import { dateLabel } from './schedule';
import type { EditionKind } from './types';

/** The edition's name in the title line. */
export function colophonName(kind: EditionKind | undefined): string {
  return kind === 'evening' ? 'Evening edition' : kind === 'weekend' ? 'The Weekend' : 'Morning edition';
}

/** "Tuesday 27 October · Morning edition" from the period the edition was bound for. */
export function colophonTitle(period: string, kind: EditionKind | undefined): string {
  return `${dateLabel(period)} · ${colophonName(kind)}`;
}

/** "48 min", "1 h 5 min". */
export function minutesText(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export interface ColophonInput {
  stories: number;
  feeds: number;
  /** Stories opened from the edition. */
  read: number;
  /** Minutes read today; 0 leaves the time out. */
  minutes: number;
  /** "17:00"; null on a past issue. */
  next: string | null;
}

/** The line under the title. Parts that have nothing to say are left out. */
export function colophonLine({ stories, feeds, read, minutes, next }: ColophonInput): string {
  const parts = [`${stories.toLocaleString('en-GB')} ${stories === 1 ? 'story' : 'stories'} from ${feeds.toLocaleString('en-GB')} ${feeds === 1 ? 'feed' : 'feeds'}`];
  if (read > 0) parts.push(`you read ${read.toLocaleString('en-GB')}${minutes > 0 ? ` in ${minutesText(minutes)}` : ''}`);
  else parts.push('you read none yet');
  if (next) parts.push(`next edition at ${next}`);
  return parts.join(' · ');
}
