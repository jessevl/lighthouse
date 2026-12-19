/**
 * @file radioDesk.ts
 * @description What the radio desk shows: whether an episode plays and how far it has come (the coral needle), the first six items of Up next as cassettes in the hue of their show (a white label when the episode is saved on this device), and the new-episode letters (at most eight, a coral dot while any wait). Pure: the queue and the player come in, a plain model comes out, so the rules can be tested without a canvas. The progress is rounded to a whole percent, so the picture repaints about once a minute while an episode plays and never in a loop.
 *
 * Used by: components/listen/RadioDesk and components/pictures/scenes/radioDesk.
 */
import { isTempId } from '@/lib/temp-id';
import type { HueName } from '@frameer/lib/hues';
import type { PlayerState } from '@/lib/player/types';
import type { QueueItem } from '@/types/api';

/** The most cassettes the desk holds. */
export const MAX_TAPES = 6;
/** The most letters on the desk. */
export const MAX_LETTERS = 8;

export interface Tape {
  id: string;
  hue: HueName;
  /** Saved on this device: the cassette carries a white label. */
  downloaded: boolean;
}

export interface RadioDeskModel {
  /** An episode is loaded and playing: the dial glows. */
  playing: boolean;
  /** How far the episode has come, 0 to 1 (a whole percent at most). */
  pct: number;
  tapes: readonly Tape[];
  /** New episodes waiting, capped at `MAX_LETTERS`. */
  letters: number;
}

export interface RadioDeskInput {
  player: Pick<PlayerState, 'kind' | 'playing' | 'position' | 'duration'>;
  upNext: readonly QueueItem[];
  /** The entry ids saved on this device. */
  downloaded: ReadonlySet<string>;
  newCount: number;
  hueOf: (feedId: string) => HueName;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

export function radioDeskModel({ player, upNext, downloaded, newCount, hueOf }: RadioDeskInput): RadioDeskModel {
  const episode = player.kind === 'episode';
  // With nothing loaded the needle stands where the first episode of Up next was left.
  const first = upNext.find((i) => i.kind === 'episode');
  const loaded = episode && player.duration > 0 ? player.position / player.duration : (first?.entry?.progress?.fraction ?? 0);
  return {
    playing: episode && player.playing,
    pct: Math.round(clamp01(loaded) * 100) / 100,
    tapes: upNext.slice(0, MAX_TAPES).map((i) => ({ id: i.id, hue: hueOf(i.entry?.feed_id ?? i.id), downloaded: i.kind === 'episode' && i.entry_id != null && downloaded.has(i.entry_id) })),
    letters: Math.min(MAX_LETTERS, Math.max(0, Math.trunc(newCount))),
  };
}

/** What changed between two models that the desk plays as an event: the front cassette changed (a new one slides in) and letters were added (they drop on the pile). */
export function radioDeskEvents(prev: RadioDeskModel, next: RadioDeskModel): { tape: boolean; letter: boolean } {
  return { tape: prev.tapes.length > 0 && next.tapes.length > 0 && prev.tapes[0]?.id !== next.tapes[0]?.id, letter: next.letters > prev.letters };
}

/** What a press on the radio does: pause or play the loaded episode, else play the first episode of Up next (nothing when the queue holds none). */
export function radioPress(loaded: boolean, upNext: readonly QueueItem[]): { do: 'toggle' } | { do: 'play'; itemId: string } | null {
  if (loaded) return { do: 'toggle' };
  const first = upNext.find((i) => i.kind === 'episode' && !isTempId(i.id));
  return first ? { do: 'play', itemId: first.id } : null;
}
