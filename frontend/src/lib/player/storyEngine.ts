/**
 * @file storyEngine.ts
 * @description The story engine: it speaks one article through the TTS store, whose audio element lives in components/tts/ListenEngine. Position and length are real seconds at the current speed (what the voice has rendered so far, estimated for the rest); a seek asks the store for media seconds, so one second at 2x is two seconds of speech.
 * Used by: components/player/PlayerHost (registers it).
 */
import { listenTimes, useTTSStore } from '@/stores/tts';
import { report } from './api';
import { loadIntent } from './engines';
import type { PlayerEngine, PlayerReport } from './types';

let audioEl: HTMLAudioElement | null = null;

/** ListenEngine hands over its audio element, for the sleep fade. */
export function setStoryAudio(el: HTMLAudioElement | null): void {
  audioEl = el;
}

/** What the voice reports right now. */
export function currentVoiceReport(): PlayerReport {
  const s = useTTSStore.getState();
  const { total, elapsed } = listenTimes(s);
  return {
    position: s.currentChunkIndex >= 0 ? elapsed : 0,
    duration: total,
    playing: s.currentEntry !== null && s.isPlaying,
    ended: false,
    chapter: null,
  };
}

let unsubscribe: (() => void) | null = null;
let last = '';

/** Tell the player whenever the voice moves: about every half second of speech, and on every play, pause and story change. */
function watch(): void {
  if (unsubscribe) return;
  unsubscribe = useTTSStore.subscribe(() => {
    const r = currentVoiceReport();
    const key = `${r.playing}|${Math.round(r.position * 2)}|${Math.round(r.duration)}|${useTTSStore.getState().currentEntry?.id ?? 0}`;
    if (key === last) return;
    last = key;
    report(r, 'story');
  });
}

function unwatch(): void {
  unsubscribe?.();
  unsubscribe = null;
  last = '';
}

export const storyEngine: PlayerEngine = {
  kind: 'story',

  load(_item, entry) {
    const tts = useTTSStore.getState();
    watch();
    const paused = !loadIntent.autoplay;
    if (!entry) return;
    // A story that is current is toggled by playEntry: start from a clean slate so load always loads.
    tts.stop();
    useTTSStore.getState().playEntry(entry, { paused });
  },

  play() {
    const s = useTTSStore.getState();
    if (s.currentEntry && !s.isPlaying) s.setPlaying(true);
  },

  pause() {
    const s = useTTSStore.getState();
    if (s.isPlaying) s.setPlaying(false);
  },

  seek(sec) {
    const s = useTTSStore.getState();
    s.seekToMedia(Math.max(0, sec) * (s.speed || 1));
  },

  setRate(rate) {
    useTTSStore.getState().setSpeed(rate);
  },

  setVolume(volume) {
    if (audioEl) audioEl.volume = Math.max(0, Math.min(1, volume));
  },

  stop() {
    unwatch();
    if (audioEl) audioEl.volume = 1;
    const s = useTTSStore.getState();
    if (s.currentEntry || s.generationStatus !== 'idle') s.stop();
  },
};
