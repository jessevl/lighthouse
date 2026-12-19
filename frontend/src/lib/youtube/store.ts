/**
 * @file store.ts
 * @description What the video engine is doing, for the screens that show it: the loaded video, where it is, the sponsor segments and what was skipped, and which slot the layer sits over. The engine writes it (lib/youtube/engine); the video page, the layer and the end card read it. Not persisted.
 * Used by: lib/youtube/engine, components/watch.
 */
import { create } from 'zustand';
import type { CaptionCue, CaptionTrack, Entry, SponsorSegment } from '@/types/api';
import type { HostTarget } from './slots';

export interface SkipNote {
  segment: SponsorSegment;
  seconds: number;
  at: number;
}

export interface VideoState {
  entry: Entry | null;
  videoId: string | null;
  /** The player exists and has a video. */
  ready: boolean;
  playing: boolean;
  ended: boolean;
  /** The picture has really been playing for a moment; until then the video's still covers the frame (YouTube's own title card shows in the first seconds). */
  framed: boolean;
  /** YouTube's own title card and bottom row are over (about four seconds of playing); until then, and while paused, the top and bottom of the frame are veiled. */
  settled: boolean;
  /** YouTube's paid-promotion notice is over (never shown for a video without one); until then its box at the top left is covered. */
  promoClear: boolean;
  /** How long the notice shows, in ms; 0 for none, null while unknown (see lib/youtube/promo). */
  promoMs: number | null;
  /** YouTube's own controls are on for this video (a quality choice the IFrame API cannot give); our layer steps aside. */
  native: boolean;
  position: number;
  duration: number;
  rate: number;
  /** Which slot the layer sits over right now. */
  target: HostTarget;
  /** Desktop only: the frame is hidden and the sound stays. */
  listenOnly: boolean;
  fullscreen: boolean;
  /** 0 to 100, as the IFrame API has it. */
  volume: number;
  muted: boolean;
  /** Captions are off unless asked for (for this session). */
  captions: boolean;
  /** The video's caption tracks (null while unknown) and what showing them takes: 'ours' draws cues in our layer, 'youtube' falls back to YouTube's own line when the cues could not be read, 'none' when the video has no track. */
  captionTracks: CaptionTrack[] | null;
  captionKey: string | null;
  captionCues: CaptionCue[] | null;
  captionState: 'off' | 'loading' | 'ours' | 'youtube' | 'none';
  /** Play all is running: an ended video moves on to the next in Watch later by itself. */
  playAll: boolean;
  /** A Play all session over videos that are not in Watch later (a playlist): the end card and the engine follow this list in its order instead of the queue. Null when Play all runs over Watch later. */
  session: Entry[] | null;
  segments: SponsorSegment[];
  /** Seconds of sponsor skipped in this video so far. */
  skippedSeconds: number;
  /** How many sponsor segments were skipped in this video. */
  skippedCount: number;
  lastSkip: SkipNote | null;
  error: string | null;
  /** A short note on the picture after a key ("Speed 1.5×", "Volume 60%"); `at` tells two equal notes apart. */
  note: { text: string; at: number } | null;
}

export const IDLE_VIDEO: VideoState = {
  entry: null,
  videoId: null,
  ready: false,
  playing: false,
  ended: false,
  framed: false,
  settled: false,
  promoClear: false,
  promoMs: null,
  native: false,
  position: 0,
  duration: 0,
  rate: 1,
  target: 'none',
  listenOnly: false,
  fullscreen: false,
  volume: 100,
  muted: false,
  captions: false,
  captionTracks: null,
  captionKey: null,
  captionCues: null,
  captionState: 'off',
  playAll: false,
  session: null,
  segments: [],
  skippedSeconds: 0,
  skippedCount: 0,
  lastSkip: null,
  error: null,
  note: null,
};

export const useVideoStore = create<VideoState>(() => ({ ...IDLE_VIDEO }));

/** Say something on the picture for a moment (VideoHost shows it). */
export function sayOnVideo(text: string): void {
  useVideoStore.setState({ note: { text, at: Date.now() } });
}
