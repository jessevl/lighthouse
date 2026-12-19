/**
 * @file continue-model.ts
 * @description The pure side of Continue: up to three rows across stories and books, latest activity first, with each kind getting a place before the rest are filled by recency.
 * Used by: ContinueRow.
 */

export type ContinueKind = 'story' | 'book';

export interface ContinueCandidate {
  kind: ContinueKind;
  id: string;
  /** Epoch ms of the last activity; 0 when unknown. */
  at: number;
}

export const CONTINUE_LIMIT = 3;

export function pickContinue<T extends ContinueCandidate>(candidates: T[], limit: number = CONTINUE_LIMIT): T[] {
  const byRecency = [...candidates].sort((a, b) => b.at - a.at);
  const chosen: T[] = [];
  // One of each kind first (the most recent of that kind), so a long run of stories does not hide the open book.
  for (const kind of ['story', 'book'] as const) {
    const first = byRecency.find((c) => c.kind === kind);
    if (first && chosen.length < limit) chosen.push(first);
  }
  for (const c of byRecency) {
    if (chosen.length >= limit) break;
    if (!chosen.includes(c)) chosen.push(c);
  }
  return chosen.sort((a, b) => b.at - a.at);
}

/** "6 min" left in a story that is `fraction` read; null when its length is unknown. */
export function minutesLeft(readingTime: number | null | undefined, fraction: number): string | null {
  if (!readingTime || readingTime <= 0) return null;
  return `${Math.max(1, Math.ceil(readingTime * (1 - Math.min(Math.max(fraction, 0), 1))))} min`;
}

/** "on your phone": the quiet note on a story that was last read on another device. */
export function elsewhereNote(deviceName: string): string {
  return `on ${deviceName}`;
}
