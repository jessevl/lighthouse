/**
 * @file TTSSettingsPanel.tsx
 * @description Settings › Speech, on Frameer's settings kit: the computer voice that reads stories aloud. The voices are the server's (Compass, the suite's AI companion), one choice for each language they speak, with a preview; the choice is kept on the server, so the voice made ahead for Up next is the person's. Speed is the device's (the audio element's rate). Without Compass there is no voice: the page says so in one line and leads to Compass.
 * Used by: components/settings/sections/SpeechSection.
 */
import { Fragment, useEffect, useRef, useState } from 'react';
import { Group, Row, SelectRow, SliderRow } from '@frameer/settings';
import { api } from '@/api/client';
import { useTTSStore } from '@/stores/tts';
import { useAiCan, useAiStore, voiceLang, voiceLangs } from '@/stores/ai';
import { LANGUAGE_NAMES } from '@/lib/story-lang';
import type { AiVoice } from '@/types/api';
import { ActionRow } from '@/components/settings/sections/parts';

const ACCENT: Record<string, string> = { 'en-US': 'American', 'en-GB': 'British' };

/** "Alba · British, female"; the accent only where a language has several. */
function voiceLabel(v: AiVoice): string {
  return `${v.name} · ${[ACCENT[v.lang], v.gender].filter(Boolean).join(', ')}`;
}

/** A row's state belongs to the voice being previewed. */
interface Preview {
  voice: string;
  state: 'loading' | 'playing';
}

export function TTSSettingsPanel() {
  const canSpeak = useAiCan('voice');
  const voices = useAiStore((s) => s.status?.voices);
  const chosen = useAiStore((s) => s.status?.voice_by_lang);
  const model = useAiStore((s) => s.status?.models.voice);
  const speed = useTTSStore((s) => s.speed);
  const setSpeed = useTTSStore((s) => s.setSpeed);
  const [preview, setPreview] = useState<Preview | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);

  useEffect(() => {
    void useAiStore.getState().load(true);
    return () => {
      audio.current?.pause();
      if (url.current) URL.revokeObjectURL(url.current);
    };
  }, []);
  useEffect(() => {
    if (audio.current) audio.current.playbackRate = speed;
  }, [speed]);

  if (!canSpeak) {
    return (
      <Group>
        <Row line="speech" label="Computer voice" hint="Reads stories aloud when Compass, the AI on your server, is connected" value="Not available" href="/settings/compass" />
      </Group>
    );
  }

  const togglePreview = async (voice: string) => {
    if (preview?.voice === voice && preview.state === 'playing') {
      audio.current?.pause();
      return;
    }
    audio.current?.pause();
    setPreview({ voice, state: 'loading' });
    try {
      const blob = await api.getSpeechPreview(voice);
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(blob);
      if (!audio.current) {
        // A short sample outside the player (nothing to queue, resume or show on the lock screen).
        audio.current = new Audio();
        audio.current.addEventListener('ended', () => setPreview(null));
        audio.current.addEventListener('pause', () => setPreview((p) => (p?.state === 'playing' ? null : p)));
      }
      audio.current.src = url.current;
      audio.current.playbackRate = speed;
      await audio.current.play();
      setPreview({ voice, state: 'playing' });
    } catch {
      setPreview(null);
    }
  };

  const langs = voiceLangs(voices ?? []);
  const names = langs.map((l) => LANGUAGE_NAMES[l] ?? l);
  return (
    <Group title="Computer voice" foot={`Reads ${names.join(' and ')} stories; made on your server${model ? ` by ${model}` : ''}.`}>
      {langs.map((lang, i) => {
        const list = (voices ?? []).filter((v) => voiceLang(v) === lang);
        const voice = list.find((v) => v.id === chosen?.[lang]) ?? list[0];
        const state = preview?.voice === voice.id ? preview.state : null;
        return (
          <Fragment key={lang}>
            <SelectRow
              line="speech"
              label={langs.length > 1 ? `${names[i]} voice` : 'Voice'}
              options={list.map((v) => ({ value: v.id, label: voiceLabel(v) }))}
              value={voice.id}
              onChange={(id) => void useAiStore.getState().setVoice(id)}
              testId={`voice-select-${lang}`}
            />
            <ActionRow line="volume" label={`Hear ${voice.name}`} action={state === 'loading' ? 'Speaking…' : state === 'playing' ? 'Stop' : 'Play'} busy={state === 'loading'} onAction={() => void togglePreview(voice.id)} testId={`voice-preview-${lang}`} />
          </Fragment>
        );
      })}
      <SliderRow line="seekforward" label="Speed" min={0.5} max={2} step={0.25} value={speed} format={(v) => `${v}×`} onChange={setSpeed} />
    </Group>
  );
}
