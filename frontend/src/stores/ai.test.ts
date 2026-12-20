/**
 * @file ai.test.ts
 * @description The computer voice's rules: a story is read when a voice speaks its language, and a chosen voice is kept for its own language.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import type { AiStatus, Entry } from '@/types/api';
import { canSpeak, useAiStore, voiceLangs } from './ai';

const voices = [
  { id: 'en-alba', name: 'Alba', lang: 'en-GB', gender: 'female' },
  { id: 'en-mary', name: 'Mary', lang: 'en-US', gender: 'female' },
  { id: 'nl-daan', name: 'Daan', lang: 'nl-NL', gender: 'male' },
];
const status = { can: { voice: true }, voices, voice_by_lang: { en: 'en-alba', nl: 'nl-daan' } } as unknown as AiStatus;
const story = (lang?: string) => ({ title: 'x', content: '', ai: lang ? { lang } : undefined }) as unknown as Entry;

beforeEach(() => useAiStore.setState({ status }));

describe('canSpeak', () => {
  it('follows the languages the voices speak; an unknown one counts as English', () => {
    expect(['en', 'nl', 'de', undefined].map((l) => canSpeak(story(l)))).toEqual([true, true, false, true]);
    expect(voiceLangs(voices)).toEqual(['en', 'nl']);
  });
});

describe('setVoice', () => {
  it('keeps one voice for each language', async () => {
    const save = vi.spyOn(api, 'updateSettings').mockResolvedValue(undefined as never);
    await useAiStore.getState().setVoice('en-mary');
    await useAiStore.getState().setVoice('nl-daan');
    expect(save.mock.calls.map((c) => c[0])).toEqual([{ 'user.speech.voice': 'en-mary' }, { 'user.speech.voice.nl': 'nl-daan' }]);
    expect(useAiStore.getState().status?.voice_by_lang).toEqual({ en: 'en-mary', nl: 'nl-daan' });
  });
});
