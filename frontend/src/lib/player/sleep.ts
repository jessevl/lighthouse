/**
 * @file sleep.ts
 * @description The one sleep timer: end of chapter, end of episode, or 5, 10, 15, 30, 45 or 60 minutes. The last 10 seconds of a timed sleep fade the sound out. Pure helpers; the player runs the clock.
 * Used by: lib/player/controller, components/player (the sleep pill).
 */
import type { PlayerKind, SleepTimer } from './types';

/** How long the fade lasts at the end of a timed sleep. */
export const FADE_MS = 10_000;

/** The minutes the sleep menu offers. */
export const SLEEP_MINUTES = [5, 10, 15, 30, 45, 60] as const;

export type SleepChoice = 'chapter' | 'end' | (typeof SLEEP_MINUTES)[number];

/** The volume (0..1) with `msLeft` of a timed sleep to go: 1 until the last 10 s, then a straight line to 0. */
export function fadeVolume(msLeft: number): number {
  if (msLeft >= FADE_MS) return 1;
  if (msLeft <= 0) return 0;
  return msLeft / FADE_MS;
}

/** The timer a choice starts at `now`. */
export function sleepFor(choice: SleepChoice | null, now: number): SleepTimer {
  if (choice === null) return null;
  if (choice === 'chapter') return { kind: 'end', chapter: true };
  if (choice === 'end') return { kind: 'end' };
  return { kind: 'minutes', endsAt: now + choice * 60_000 };
}

/** The choices the sleep menu lists (and the key cycles through). "End of chapter" needs chapters. */
export function sleepChoices(opts: { chapters: boolean }): (SleepChoice | null)[] {
  return [null, ...(opts.chapters ? (['chapter'] as const) : []), 'end', ...SLEEP_MINUTES];
}

/** The choice that follows the running timer (off after 60). */
export function nextSleepChoice(current: SleepTimer, opts: { chapters: boolean }): SleepChoice | null {
  const order = sleepChoices(opts);
  const at = order.findIndex((choice) => {
    if (current === null) return choice === null;
    if (current.kind === 'end') return current.chapter ? choice === 'chapter' : choice === 'end';
    return typeof choice === 'number';
  });
  if (current?.kind === 'minutes') {
    // The nearest preset at or above what is left.
    const left = Math.max(0, current.endsAt - Date.now()) / 60_000;
    const preset = SLEEP_MINUTES.find((p) => left <= p + 0.5) ?? 60;
    const i = order.indexOf(preset);
    return order[(i + 1) % order.length];
  }
  return order[(at + 1) % order.length];
}

const WHAT: Record<PlayerKind, string> = { episode: 'episode', story: 'story', video: 'video' };

/** What the pill says: "Sleep" when off, else the setting ("End of chapter", "End of episode", "12 min" left). */
export function sleepLabel(sleep: SleepTimer, kind: PlayerKind | null, now: number = Date.now()): string {
  if (!sleep) return 'Sleep';
  if (sleep.kind === 'end') return sleep.chapter ? 'End of chapter' : `End of ${WHAT[kind ?? 'episode'] ?? 'episode'}`;
  return `${Math.max(1, Math.ceil((sleep.endsAt - now) / 60_000))} min`;
}

/** Whether a timed sleep has run out. */
export function sleepExpired(sleep: SleepTimer, now: number): boolean {
  return sleep?.kind === 'minutes' && now >= sleep.endsAt;
}

/** The choice a running timer shows as ticked in the menu: a minutes timer ticks the preset it was started with only while it still has that many minutes, so none (the pill shows the time left). */
export function activeSleepChoice(sleep: SleepTimer): SleepChoice | null {
  if (!sleep) return null;
  if (sleep.kind === 'end') return sleep.chapter ? 'chapter' : 'end';
  return null;
}
