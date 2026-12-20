/**
 * TTS Store
 * The server voice behind Listen: Compass (the suite's AI companion) speaks a story's passages on the Lighthouse server;
 * this store asks for them one at a time and stays about two ahead of playback, so the first
 * words play soon after Listen and nothing is made that may never be heard. The server cuts the story into passages
 * (GET /v1/entries/:id/speech), so the device, the background work that speaks Up next ahead, and the offline copies
 * ask for the same ones. A passage downloaded with Up next plays from the device (lib/offline/speech-copies).
 *
 * This store is the voice behind the player's story engine (lib/player/storyEngine). It holds the passages, their
 * measured durations and the position. Up next, the sleep timer and what plays after a story belong to the player (lib/player);
 * the store tells it a story is over through `setTTSHooks`.
 * The audio element itself lives in components/tts/ListenEngine, which only reports back through `setPosition` and `chunkEnded`.
 * Speed is applied once, by the audio element's playbackRate: the voice always speaks at 1x.
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Entry } from '@/types/api';
import { api } from '@/api/client';
import { KEYS } from '@/lib/storage-keys';
import {
  audioDuration,
  elapsedSeconds,
  locate,
  prepareTextForTTS,
  silentWav,
  splitTextIntoPassages,
  totalSeconds,
} from '@/lib/listen-passages';
import { fullTextOf } from '@/lib/full-text';
import { dropLegacyAudioCache, dropOnDeviceVoice } from '@/lib/tts/ahead';
import { speechCopy } from '@/lib/offline/speech-copies';
import { useAiStore } from '@/stores/ai';

export interface TTSChunk {
  index: number;
  text: string;
  audioBlob: Blob;
  audioUrl: string;
}

type TTSGenerationStatus = 'idle' | 'generating' | 'done' | 'error';

/** What the player tells the voice at the end of a story. */
export interface TTSHooks {
  /** The story is over: the player picks what plays next. */
  done?: () => void;
}
let hooks: TTSHooks = {};
export function setTTSHooks(next: TTSHooks): void {
  hooks = next;
}
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

/** The index of the step nearest to `speed` (a speed set in Settings may sit between steps). */
export function nearestSpeedIndex(speed: number): number {
  let best = 0;
  SPEEDS.forEach((s, i) => {
    if (Math.abs(s - speed) < Math.abs(SPEEDS[best] - speed)) best = i;
  });
  return best;
}

interface TTSState {
  generationStatus: TTSGenerationStatus;
  chunks: TTSChunk[];
  currentChunkIndex: number;
  isPlaying: boolean;
  currentEntry: Entry | null;
  /** Listen is asking the server for this story's passages (it reads the full article first when the feed gave a preview). */
  fetchingTextFor: string | null;
  pendingPassages: string[];
  nextPassageIndex: number;
  isRenderingPassage: boolean;
  /** The voice the passages of this story are spoken in. */
  voice: string;

  /** Seconds (at 1x) each spoken passage lasts, by passage index. */
  durations: Record<number, number>;
  /** Seconds (at 1x) into the current passage, reported by the audio element. */
  positionSeconds: number;
  /** Playback reached the end of the spoken passages and waits for the next one. */
  stalled: boolean;
  /** A seek the audio element has yet to apply. */
  seekRequest: { nonce: number; offset: number } | null;

  // Settings (persisted)
  speed: number;

  // Actions
  generate: (passages: string[], entry: Entry, voice: string) => void;
  /** Listen to a story: toggles it when it is the current one, otherwise starts it. With `paused` its first passage waits for play. */
  playEntry: (entry: Entry, opts?: { paused?: boolean }) => void;
  /** The audio element finished a passage. */
  chunkEnded: () => void;
  abort: () => void;
  /** Stops and forgets the current story. */
  stop: () => void;
  setPlaying: (playing: boolean) => void;
  togglePlaying: () => void;
  setCurrentChunkIndex: (index: number) => void;
  setPosition: (seconds: number) => void;
  seekToMedia: (mediaSeconds: number) => void;
  /** Seeks by real seconds (the rate is taken into account). */
  seekBy: (realSeconds: number) => void;
  jumpToPassage: (index: number) => void;
  previousParagraph: () => void;
  /** Jump to the next passage when it is spoken; otherwise nothing. */
  nextParagraph: () => void;
  cycleSpeed: () => void;
  requestNextPassage: () => void;
  receivePassage: (index: number, text: string, blob: Blob) => void;
  ensureSinglePassageBuffer: () => void;
  cleanup: () => void;
  setSpeed: (speed: number) => void;
}

export { prepareTextForTTS };

/** Bumped by every Listen that asks for passages, and by Stop: an answer that is no longer the latest does not start speaking. */
let textRequest = 0;

/** The e2e harness has no voice: with `window.__E2E_TTS__` set, passages are short silent WAVs. Dead in production. */
function e2eVoice(): boolean {
  return typeof window !== 'undefined' && !!(window as unknown as { __E2E_TTS__?: unknown }).__E2E_TTS__;
}

/** Seconds each stand-in passage lasts: the flag itself when it is a number, else 1. */
function e2ePassageSeconds(): number {
  const flag = (window as unknown as { __E2E_TTS__?: unknown }).__E2E_TTS__;
  return typeof flag === 'number' && flag > 0 ? flag : 1;
}

/** The person's voice for a language (Settings, Speech; kept on the server so the voice made ahead is theirs). */
function currentVoice(lang: string): string {
  return useAiStore.getState().status?.voice_by_lang?.[lang || 'en'] ?? '';
}

/** The story loads paused (the band after a reload). Consumed by its first passage. */
let holdStart = false;

/** Whether a passage that arrives belongs to the story being spoken now (same place, same words). */
export function isPassageOfStory(s: Pick<TTSState, 'generationStatus' | 'pendingPassages'>, index: number, text: string): boolean {
  return s.generationStatus === 'generating' && s.pendingPassages[index] === text;
}

// Earlier versions kept rendered passages and the on-device voice model on the device; that space is given back.
dropLegacyAudioCache();
dropOnDeviceVoice();

const IDLE = {
  generationStatus: 'idle' as TTSGenerationStatus,
  chunks: [] as TTSChunk[],
  currentChunkIndex: -1,
  isPlaying: false,
  currentEntry: null as Entry | null,
  fetchingTextFor: null as string | null,
  pendingPassages: [] as string[],
  nextPassageIndex: 0,
  isRenderingPassage: false,
  voice: '',
  durations: {} as Record<number, number>,
  positionSeconds: 0,
  stalled: false,
  seekRequest: null as TTSState['seekRequest'],
};

export const useTTSStore = create<TTSState>()(
  persist(
    (set, get) => ({
      ...IDLE,
      speed: 1,

      receivePassage: (index, text, blob) => {
        const url = URL.createObjectURL(blob);
        const chunk: TTSChunk = { index, text, audioBlob: blob, audioUrl: url };

        const before = get();
        if (before.chunks.some((existing) => existing.index === index)) {
          URL.revokeObjectURL(url);
          set({ isRenderingPassage: false });
          return;
        }

        set((s) => {
          const newChunks = [...s.chunks, chunk].sort((a, b) => a.index - b.index);
          // The first chunk starts playback; a chunk playback was waiting for carries on from it.
          const shouldAutoStart = s.currentChunkIndex === -1 && newChunks.length === 1;
          const resumesStall = s.stalled && index === s.currentChunkIndex + 1;
          const isDone =
            newChunks.length >= s.pendingPassages.length &&
            s.nextPassageIndex >= s.pendingPassages.length;

          return {
            chunks: newChunks,
            currentChunkIndex: shouldAutoStart ? 0 : resumesStall ? index : s.currentChunkIndex,
            positionSeconds: resumesStall || shouldAutoStart ? 0 : s.positionSeconds,
            stalled: resumesStall ? false : s.stalled,
            isPlaying: shouldAutoStart ? !holdStart : s.isPlaying,
            isRenderingPassage: false,
            generationStatus: isDone ? 'done' : s.generationStatus,
          };
        });

        if (before.currentChunkIndex === -1 && before.chunks.length === 0) holdStart = false;

        void audioDuration(blob).then((seconds) => {
          if (seconds && get().chunks.some((c) => c.audioUrl === url)) {
            set((s) => ({ durations: { ...s.durations, [index]: seconds } }));
          }
        });
        get().ensureSinglePassageBuffer();
      },

      generate: (passages, entry, voice) => {
        const state = get();
        // A story started now wins over passages still being asked for another.
        if (state.fetchingTextFor !== null && state.fetchingTextFor !== entry.id) textRequest++;
        state.chunks.forEach((chunk) => URL.revokeObjectURL(chunk.audioUrl));
        set({
          ...IDLE,
          generationStatus: 'generating',
          currentEntry: entry,
          pendingPassages: passages,
          voice,
        });
        get().ensureSinglePassageBuffer();
      },

      playEntry: (entry, opts) => {
        const s = get();
        if (s.fetchingTextFor === entry.id) return;
        if (s.currentEntry?.id === entry.id && s.generationStatus !== 'idle') {
          s.togglePlaying();
          return;
        }
        // Loaded but not played (the band after a reload): the first passage waits for play.
        holdStart = !!opts?.paused;
        if (e2eVoice()) {
          const text = prepareTextForTTS(fullTextOf(entry));
          if (text.length > 0) get().generate(splitTextIntoPassages(text), entry, 'e2e');
          return;
        }
        // The server cuts the story (the full article: it fetches it when the feed gave only a preview).
        const mine = ++textRequest;
        set({ fetchingTextFor: entry.id });
        void api
          .getSpeechPassages(entry.id)
          .then((answer) => {
            if (mine !== textRequest) return;
            set({ fetchingTextFor: null });
            if (answer.passages.length > 0) get().generate(answer.passages, entry, currentVoice(answer.lang) || answer.voice);
          })
          .catch(() => {
            if (mine === textRequest) set({ fetchingTextFor: null });
          });
      },

      chunkEnded: () => {
        const s = get();
        const next = s.currentChunkIndex + 1;
        if (next < s.chunks.length) {
          set({ currentChunkIndex: next, positionSeconds: 0 });
          get().ensureSinglePassageBuffer();
          return;
        }
        if (s.chunks.length < s.pendingPassages.length && s.generationStatus === 'generating') {
          set({ stalled: true });
          get().ensureSinglePassageBuffer();
          return;
        }
        // The story is over: the player picks what plays next.
        if (hooks.done) hooks.done();
        else get().stop();
      },

      abort: () => {
        set({
          generationStatus: 'idle',
          isPlaying: false,
          isRenderingPassage: false,
        });
      },

      stop: () => {
        textRequest++;
        holdStart = false;
        set({ fetchingTextFor: null });
        get().abort();
        get().cleanup();
      },

      setPlaying: (playing) => set({ isPlaying: playing }),

      togglePlaying: () => {
        const s = get();
        if (!s.currentEntry) return;
        set({ isPlaying: !s.isPlaying });
      },

      setCurrentChunkIndex: (index) => {
        set({ currentChunkIndex: index, positionSeconds: 0, stalled: false });
        get().ensureSinglePassageBuffer();
      },

      setPosition: (seconds) => set({ positionSeconds: seconds }),

      seekToMedia: (mediaSeconds) => {
        const s = get();
        if (s.chunks.length === 0) return;
        const where = locate(s.pendingPassages, s.durations, mediaSeconds);
        // Only rendered passages can be played: a seek past them lands at the end of the last one.
        const index = Math.min(where.index, s.chunks.length - 1);
        const offset = index === where.index ? where.offset : Math.max(0, (s.durations[index] ?? 0) - 0.05);
        set({
          currentChunkIndex: index,
          positionSeconds: offset,
          stalled: false,
          seekRequest: { nonce: (s.seekRequest?.nonce ?? 0) + 1, offset },
        });
        get().ensureSinglePassageBuffer();
      },

      seekBy: (realSeconds) => {
        const s = get();
        if (s.currentChunkIndex < 0) return;
        const here = elapsedSeconds(s.pendingPassages, s.durations, s.currentChunkIndex, s.positionSeconds);
        get().seekToMedia(here + realSeconds * s.speed);
      },

      jumpToPassage: (index) => {
        const s = get();
        if (s.chunks.length === 0) return;
        const i = Math.max(0, Math.min(index, s.chunks.length - 1));
        set({
          currentChunkIndex: i,
          positionSeconds: 0,
          stalled: false,
          seekRequest: { nonce: (s.seekRequest?.nonce ?? 0) + 1, offset: 0 },
        });
        get().ensureSinglePassageBuffer();
      },

      previousParagraph: () => {
        const s = get();
        if (s.currentChunkIndex < 0) return;
        get().jumpToPassage(s.positionSeconds > 2 ? s.currentChunkIndex : s.currentChunkIndex - 1);
      },

      nextParagraph: () => {
        const s = get();
        if (s.currentChunkIndex < 0 || s.currentChunkIndex + 1 >= s.chunks.length) return;
        get().jumpToPassage(s.currentChunkIndex + 1);
      },

      cycleSpeed: () => {
        set({ speed: SPEEDS[(nearestSpeedIndex(get().speed) + 1) % SPEEDS.length] });
      },

      requestNextPassage: () => {
        const state = get();

        if (state.generationStatus !== 'generating') return;
        if (state.isRenderingPassage) return;
        if (state.nextPassageIndex >= state.pendingPassages.length) {
          if (state.chunks.length >= state.pendingPassages.length) {
            set({ generationStatus: 'done' });
          }
          return;
        }

        const passageIndex = state.nextPassageIndex;
        const passage = state.pendingPassages[passageIndex];
        const entryId = state.currentEntry?.id ?? '';

        set({
          nextPassageIndex: passageIndex + 1,
          isRenderingPassage: true,
        });

        // The passage list of this story: a passage that arrives after another story began is dropped.
        const mine = state.pendingPassages;
        const stillMine = () => get().pendingPassages === mine && get().generationStatus === 'generating';

        if (e2eVoice()) {
          setTimeout(() => {
            if (stillMine()) get().receivePassage(passageIndex, passage, silentWav(e2ePassageSeconds()));
          }, 20);
          return;
        }

        // The copy downloaded with Up next first, else the server (its cache, or Compass speaking now).
        void speechCopy(entryId, passageIndex, state.voice)
          .then((copy) => copy ?? api.getSpeechAudio(entryId, passageIndex, state.voice))
          .then((blob) => {
            if (stillMine()) get().receivePassage(passageIndex, passage, blob);
          })
          .catch(() => {
            if (!stillMine()) return;
            // The voice is away: the story ends where the spoken passages end.
            set({ isRenderingPassage: false, generationStatus: 'error', pendingPassages: mine.slice(0, get().chunks.length) });
            if (get().chunks.length === 0) get().stop();
          });
      },

      ensureSinglePassageBuffer: () => {
        const state = get();

        if (state.generationStatus !== 'generating') return;

        const targetRenderedCount =
          state.currentChunkIndex < 0
            ? 1
            : Math.min(state.pendingPassages.length, state.currentChunkIndex + 2);

        if (state.chunks.length < targetRenderedCount || state.stalled) {
          get().requestNextPassage();
          return;
        }

        if (
          state.chunks.length >= state.pendingPassages.length &&
          state.nextPassageIndex >= state.pendingPassages.length &&
          !state.isRenderingPassage
        ) {
          set({ generationStatus: 'done' });
        }
      },

      cleanup: () => {
        const state = get();
        state.chunks.forEach((chunk) => URL.revokeObjectURL(chunk.audioUrl));
        set({ ...IDLE });
      },

      setSpeed: (speed) => set({ speed }),
    }),
    {
      name: KEYS.tts,
      // v2: the voice lives on the server (Settings, Speech); only the speed stays on the device.
      version: 2,
      migrate: (persisted) => {
        const saved = (persisted ?? {}) as { speed?: unknown };
        return { speed: typeof saved.speed === 'number' ? saved.speed : 1 } as { speed: number };
      },
      partialize: (state) => ({
        speed: state.speed,
      }),
    }
  )
);

/** Seconds of the whole story, how far in, and how long is left, all in real time at the current rate. */
export function listenTimes(s: Pick<TTSState, 'pendingPassages' | 'durations' | 'currentChunkIndex' | 'positionSeconds' | 'speed'>) {
  const rate = s.speed || 1;
  const total = totalSeconds(s.pendingPassages, s.durations) / rate;
  const elapsed = elapsedSeconds(s.pendingPassages, s.durations, Math.max(0, s.currentChunkIndex), s.positionSeconds) / rate;
  return { total, elapsed, left: Math.max(0, total - elapsed) };
}
