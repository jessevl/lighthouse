/**
 * @file ai.ts
 * @description What Compass (the suite's AI companion) may do for this person and which machine text they see: the
 * answer of `GET /v1/ai`, read at start and every ten minutes, kept on the device so stored AI text (summaries, Today's
 * lines) still shows offline. Hiding a kind of AI text ("Hide AI summaries" in the AI mark's sheet) and the languages
 * the person reads are theirs on the server (`user.ai.hidden`, `user.ai.languages`), so every device follows. Nothing
 * here shows an error: without Compass the features simply are not there.
 * Used by: the list rows, the reader, Today, Listen, Settings (Compass, Speech).
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from '@/api/client';
import type { AiFeature, AiStatus, AiVoice } from '@/types/api';
import { KEYS } from '@/lib/storage-keys';
import { storyLang } from '@/lib/story-lang';
import type { Entry } from '@/types/api';

const REFRESH_MS = 10 * 60 * 1000;

interface AiState {
  status: AiStatus | null;
  loadedAt: number;
  load: (force?: boolean) => Promise<void>;
  /** Hide (or show again) a kind of AI text for this person on every device. */
  setHidden: (kind: 'summary' | 'today' | 'digest', hidden: boolean) => Promise<void>;
  setLanguages: (langs: string[]) => Promise<void>;
  /** Reads the voice's own language with it from now on. */
  setVoice: (voice: string) => Promise<void>;
}

let timer: ReturnType<typeof setInterval> | null = null;

export const useAiStore = create<AiState>()(
  persist(
    (set, get) => ({
      status: null,
      loadedAt: 0,
      load: async (force = false) => {
        if (!force && Date.now() - get().loadedAt < 30_000) return;
        try {
          const status = await api.getAi();
          set({ status, loadedAt: Date.now() });
        } catch {
          // Offline or an older server: keep what is known.
        }
        if (!timer && typeof window !== 'undefined') timer = setInterval(() => void get().load(true), REFRESH_MS);
      },
      setHidden: async (kind, hidden) => {
        const status = get().status;
        if (!status) return;
        const next = hidden ? [...new Set([...status.hidden, kind])] : status.hidden.filter((k) => k !== kind);
        set({ status: { ...status, hidden: next, show: { ...status.show, [kind]: !hidden && (status.admin?.switches[kind] ?? true) } } });
        try {
          await api.updateSettings({ 'user.ai.hidden': next });
        } finally {
          void get().load(true);
        }
      },
      setLanguages: async (langs) => {
        const status = get().status;
        if (status) set({ status: { ...status, languages: langs } });
        await api.updateSettings({ 'user.ai.languages': langs });
      },
      setVoice: async (voice) => {
        const status = get().status;
        const picked = status?.voices.find((v) => v.id === voice);
        if (!status || !picked) return;
        const lang = voiceLang(picked);
        set({ status: { ...status, voice_by_lang: { ...status.voice_by_lang, [lang]: voice } } });
        await api.updateSettings({ [lang === 'en' ? 'user.speech.voice' : `user.speech.voice.${lang}`]: voice });
      },
    }),
    { name: KEYS.ai, partialize: (s) => ({ status: s.status }) },
  ),
);

/** Whether stored machine text of a kind shows for this person (the admin's switch and their own choice). */
export function useAiShow(feature: AiFeature): boolean {
  return useAiStore((s) => s.status?.show[feature] === true);
}

/** Whether a feature may be used now (switched on and offered by Compass). */
export function useAiCan(feature: AiFeature): boolean {
  return useAiStore((s) => s.status?.can[feature] === true);
}

/** The language a voice speaks, without its region: "en" for "en-GB". */
export function voiceLang(voice: AiVoice): string {
  return voice.lang.split('-')[0];
}

/** The languages the computer voice speaks, in Compass's order. */
export function voiceLangs(voices: AiVoice[]): string[] {
  return [...new Set(voices.map(voiceLang))];
}

/**
 * Whether the computer voice can read a story: Compass offers the voice and one speaks the story's language. A story
 * whose language cannot be told (too little text) counts as English.
 */
export function canSpeak(entry: Pick<Entry, 'ai' | 'title' | 'content'>, html?: string, status = useAiStore.getState().status): boolean {
  if (status?.can.voice !== true) return false;
  const lang = storyLang(entry, html) ?? 'en';
  return status.voices.some((v) => voiceLang(v) === lang);
}

/** `canSpeak` as a hook: Listen is drawn only where it can play. */
export function useCanSpeak(entry: Pick<Entry, 'ai' | 'title' | 'content'>, html?: string): boolean {
  const status = useAiStore((s) => s.status);
  return useMemo(() => canSpeak(entry, html, status), [entry, html, status]);
}
