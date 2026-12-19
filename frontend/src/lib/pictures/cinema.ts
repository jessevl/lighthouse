/**
 * @file cinema.ts
 * @description What the little cinema shows: whether a video plays and how far it has come (the progress along the screen's foot and the take-up reel), one film can for each video in Watch later (at most eight, in the colour of its channel), one ticket for each new video (at most eight), and the channel colour the screen takes. Pure: the video and the queues come in, a plain model comes out, so the rules can be tested without a canvas. The progress is rounded to a whole percent, so the picture repaints about once a minute while a video plays and never in a loop.
 *
 * Used by: components/watch/WatchBand and components/pictures/scenes/cinema.
 */
import type { HueName } from '@frameer/lib/hues';
import type { Entry, QueueItem } from '@/types/api';

/** The most film cans and tickets on the slab. */
export const MAX_CANS = 8;
export const MAX_TICKETS = 8;

export interface CinemaModel {
  /** A video is loaded (paused or playing): the screen shows a frame, not a play mark. */
  loaded: boolean;
  playing: boolean;
  /** How far the video has come, 0 to 1 (a whole percent at most). */
  pct: number;
  /** One can per video in Watch later, the next one on top. */
  cans: readonly HueName[];
  /** New videos waiting, capped at `MAX_TICKETS`. */
  tickets: number;
  /** The channel colour on the screen. */
  hue: HueName;
}

export interface CinemaInput {
  video: { entry: Pick<Entry, 'feed_id' | 'progress' | 'duration'> | null; playing: boolean; position: number; duration: number };
  later: readonly Pick<QueueItem, 'entry'>[];
  newCount: number;
  hueOf: (feedId: string) => HueName;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

export function cinemaModel({ video, later, newCount, hueOf }: CinemaInput): CinemaModel {
  const loaded = video.entry != null;
  const first = later.find((i) => i.entry)?.entry;
  const shown = video.entry ?? first;
  const total = video.duration || video.entry?.duration || 0;
  // With nothing loaded the reel stands where the first video of Watch later was left.
  const pct = loaded ? (total > 0 ? video.position / total : 0) : (first?.progress?.fraction ?? 0);
  return {
    loaded,
    playing: loaded && video.playing,
    pct: Math.round(clamp01(pct) * 100) / 100,
    cans: later
      .filter((i) => i.entry)
      .slice(0, MAX_CANS)
      .map((i) => hueOf(i.entry?.feed_id ?? '')),
    tickets: Math.min(MAX_TICKETS, Math.max(0, Math.trunc(newCount))),
    hue: shown ? hueOf(shown.feed_id) : 'blue',
  };
}

/** What changed between two models that the cinema plays as an event: a can was added (it drops on the stack) and tickets were added (they drop on the pile). */
export function cinemaEvents(prev: CinemaModel, next: CinemaModel): { can: boolean; ticket: boolean } {
  return { can: next.cans.length > prev.cans.length, ticket: next.tickets > prev.tickets };
}

/** What a press on the screen does: pause or play the loaded video, else open the first video of Watch later (nothing when it is empty). */
export function cinemaPress(loaded: boolean, later: readonly Pick<QueueItem, 'entry'>[]): { do: 'toggle' } | { do: 'open'; entry: Entry } | null {
  if (loaded) return { do: 'toggle' };
  const first = later.find((i) => i.entry)?.entry;
  return first ? { do: 'open', entry: first as Entry } : null;
}
