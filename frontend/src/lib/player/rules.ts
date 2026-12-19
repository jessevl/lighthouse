/**
 * @file rules.ts
 * @description The per-show rules the player applies to an episode, as pure functions: where to start (the newest of the local and the server position, past the intro), when the episode counts as over (before the outro), and which chapter a time falls in.
 * Used by: lib/player/controller, components/player/NowPlaying.
 */
import type { PlayerChapter } from './types';

export interface StartInput {
  /** The position the server holds (seconds, and the server clock in ms). */
  server?: { seconds: number | null; updated_at: number } | null;
  /** The position this device kept (seconds, and when in ms). */
  local?: { seconds: number; at: number } | null;
  duration: number;
  skipIntro?: number;
  skipOutro?: number;
}

/** Seconds from the end within which an episode counts as heard to the end. */
export const FINISHED_MARGIN = 20;

/** When the episode is over: `skip_outro` seconds before its end (the end itself without a rule or a duration). */
export function endAt(duration: number, skipOutro = 0): number {
  if (!(duration > 0)) return Infinity;
  return Math.max(0, duration - Math.max(0, skipOutro));
}

/** Whether a position is at the end of the episode (or past where the outro rule cuts it). */
export function isFinished(position: number, duration: number, skipOutro = 0): boolean {
  if (!(duration > 0)) return false;
  return position >= endAt(duration, skipOutro) - 0.5 || position >= duration - FINISHED_MARGIN;
}

/**
 * Where an episode starts: the newest of the local and the server position; at 0 when that is the end; and never inside the intro the show skips.
 */
export function resolveStart({ server, local, duration, skipIntro = 0, skipOutro = 0 }: StartInput): number {
  const remote = server && server.seconds != null && server.seconds > 0 ? { seconds: server.seconds, at: server.updated_at } : null;
  const mine = local && local.seconds > 0 ? local : null;
  let seconds: number;
  if (remote && mine) seconds = mine.at >= remote.at ? mine.seconds : remote.seconds;
  else seconds = (mine ?? remote)?.seconds ?? 0;
  if (duration > 0 && isFinished(seconds, duration, skipOutro)) seconds = 0;
  // An intro rule longer than the episode must not start it at its end.
  const intro = duration > 0 ? Math.min(skipIntro, Math.max(0, duration - 5)) : skipIntro;
  if (seconds < intro) seconds = intro;
  return Math.max(0, seconds);
}

/** The speed an episode plays at: the show's rule; a show at 1× (no speed of its own) follows the default for everything. */
export function episodeRate(rules: { speed?: number } | null | undefined, fallback = 1): number {
  const speed = rules?.speed;
  if (speed && speed > 0 && speed !== 1) return speed;
  return fallback > 0 ? fallback : 1;
}

/** The index of the chapter `position` falls in (-1 before the first). Chapters must be sorted by time. */
export function chapterIndexAt(chapters: readonly PlayerChapter[], position: number): number {
  let found = -1;
  for (let i = 0; i < chapters.length; i++) {
    if (chapters[i].t <= position + 0.25) found = i;
    else break;
  }
  return found;
}

/** The chapter at `position`, or null. */
export function chapterAt(chapters: readonly PlayerChapter[], position: number): PlayerChapter | null {
  const i = chapterIndexAt(chapters, position);
  return i >= 0 ? chapters[i] : null;
}

/** Chapters sorted by time with empty titles dropped. */
export function cleanChapters(chapters: readonly PlayerChapter[] | undefined | null): PlayerChapter[] {
  return (chapters ?? [])
    .filter((c) => Number.isFinite(c.t) && c.t >= 0 && c.title.trim().length > 0)
    .map((c) => ({ t: c.t, title: c.title.trim() }))
    .sort((a, b) => a.t - b.t);
}

/** The second the chapter at `position` ends: the start of the next, else the end of the episode. */
export function chapterEndAt(chapters: readonly PlayerChapter[], position: number, duration: number): number {
  const i = chapterIndexAt(chapters, position);
  const next = chapters[i + 1];
  return next ? next.t : duration > 0 ? duration : Infinity;
}

/** Whether trim silence and voice boost are wanted: a show's own 'on' or 'off' wins, '' (or no rules yet) follows the default. */
export function wantedSound(
  rules: { trim_silence?: string; voice_boost?: string } | null | undefined,
  defaults: { trim: boolean; boost: boolean },
): { trim: boolean; boost: boolean } {
  const pick = (own: string | undefined, fallback: boolean) => (own === 'on' ? true : own === 'off' ? false : fallback);
  return { trim: pick(rules?.trim_silence, defaults.trim), boost: pick(rules?.voice_boost, defaults.boost) };
}
