/**
 * @file types.ts
 * @description The player's engine contract. One engine per kind of thing that plays: an episode (audio), a story (speech), a video (the YouTube iframe). The engine does the playing and reports back; the player owns the queue, the position handoff and the band.
 * Used by: lib/player/api, the player, the engines.
 */
import type { Entry, QueueItem, QueueKind } from '@/types/api';

export type PlayerKind = QueueKind;

/** A chapter as the player shows it. */
export interface PlayerChapter {
  t: number;
  title: string;
}

/** What an engine tells the player, as often as it likes (about every second while playing). */
export interface PlayerReport {
  position: number;
  duration: number;
  playing: boolean;
  ended: boolean;
  chapter?: PlayerChapter | null;
}

export interface PlayerEngine {
  kind: PlayerKind;
  /** Get the item ready at `startAt` seconds. `entry` is null when the item's entry is not known. */
  load(item: QueueItem, entry: Entry | null, startAt: number): void | Promise<void>;
  play(): void;
  pause(): void;
  seek(sec: number): void;
  setRate(rate: number): void;
  stop(): void;
  /** Optional: trim silence and voice boost (an episode engine only; it plays plainly where it cannot). */
  setEffects?(effects: { trim: boolean; boost: boolean }): void;
  /** Optional: the sleep timer fades the last 10 s through this (0 to 1). An engine without it just pauses. */
  setVolume?(volume: number): void;
}

/** A running sleep timer: minutes set (`endsAt` is ms since the epoch), or until the episode ends (`chapter`: until the chapter ends). */
export type SleepTimer = { kind: 'minutes'; endsAt: number } | { kind: 'end'; chapter?: boolean } | null;

export interface PlayerState {
  item: QueueItem | null;
  entry: Entry | null;
  kind: PlayerKind | null;
  playing: boolean;
  position: number;
  duration: number;
  rate: number;
  chapter: PlayerChapter | null;
  sleep: SleepTimer;
}

export const IDLE_PLAYER: PlayerState = {
  item: null,
  entry: null,
  kind: null,
  playing: false,
  position: 0,
  duration: 0,
  rate: 1,
  chapter: null,
  sleep: null,
};
