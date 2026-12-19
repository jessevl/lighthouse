/**
 * @file useStoryTranslation.ts
 * @description The translation of one open story (Compass, on demand): start, stop, and what is written so far. It
 * streams from the server into the AI block ("Translated by AI"); the server keeps the finished translation, so asking
 * again is instant. Switching stories drops it.
 * Used by: components/entries/ArticleContent, components/entries/StoryAi.
 */
import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { useAiStore } from '@/stores/ai';
import type { AiTranslation } from '@/types/api';

export type TranslationState =
  | { phase: 'off' }
  | { phase: 'writing'; text: string }
  | { phase: 'ready'; result: AiTranslation };

/** The translation of one story: start, stop, what is written so far. Switching stories drops it. */
export function useStoryTranslation(entryId: string) {
  // The state belongs to one story: another story reads as off, and leaving a story stops its stream.
  const [held, setHeld] = useState<{ id: string; state: TranslationState }>({ id: entryId, state: { phase: 'off' } });
  const state: TranslationState = held.id === entryId ? held.state : { phase: 'off' };
  const setState = (next: TranslationState) => setHeld({ id: entryId, state: next });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), [entryId]);
  const start = () => {
    const to = useAiStore.getState().status?.languages[0] ?? 'en';
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setState({ phase: 'writing', text: '' });
    api
      .streamTranslation(entryId, to, (text) => setState({ phase: 'writing', text }), ctrl.signal)
      .then((result) => {
        if (!ctrl.signal.aborted) setState({ phase: 'ready', result });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setState({ phase: 'off' });
      });
  };
  const stop = () => {
    abort.current?.abort();
    setState({ phase: 'off' });
  };
  return { state, start, stop };
}

