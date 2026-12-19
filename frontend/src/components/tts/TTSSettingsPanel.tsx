/**
 * @file TTSSettingsPanel.tsx
 * @description Settings › Speech, on Frameer's settings kit: the computer voice that reads stories aloud. The voice is the server's (Compass, the suite's AI companion: Kokoro, English only); the voices come from Compass's capabilities, American first, and the person's choice is kept on the server, so the voice made ahead for Up next is theirs. Speed is the device's (the audio element's rate). Preview speaks one sentence. Without Compass there is no voice: the page says so in one line and leads to Compass.
 * Used by: components/settings/sections/SpeechSection.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Group, Row, SelectRow, SliderRow } from '@frameer/settings';
import { api } from '@/api/client';
import { useTTSStore } from '@/stores/tts';
import { orderedVoices, useAiCan, useAiStore } from '@/stores/ai';
import { ActionRow } from '@/components/settings/sections/parts';

const ACCENT: Record<string, string> = { 'en-US': 'American', 'en-GB': 'British' };

export function TTSSettingsPanel() {
  const canSpeak = useAiCan('voice');
  const voices = useAiStore((s) => s.status?.voices);
  const voice = useAiStore((s) => s.status?.voice ?? '');
  const model = useAiStore((s) => s.status?.models.voice);
  const speed = useTTSStore((s) => s.speed);
  const setSpeed = useTTSStore((s) => s.setSpeed);
  const list = useMemo(() => orderedVoices(voices ?? []), [voices]);
  const [preview, setPreview] = useState<'idle' | 'loading' | 'playing'>('idle');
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

  const togglePreview = async () => {
    if (preview === 'playing') {
      audio.current?.pause();
      return;
    }
    setPreview('loading');
    try {
      const blob = await api.getSpeechPreview(voice);
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(blob);
      if (!audio.current) {
        // A short sample outside the player (nothing to queue, resume or show on the lock screen).
        audio.current = new Audio();
        audio.current.addEventListener('ended', () => setPreview('idle'));
        audio.current.addEventListener('pause', () => setPreview('idle'));
        audio.current.addEventListener('play', () => setPreview('playing'));
      }
      audio.current.src = url.current;
      audio.current.playbackRate = speed;
      await audio.current.play();
    } catch {
      setPreview('idle');
    }
  };

  return (
    <Group title="Computer voice" foot={`English stories only; made on your server${model ? ` by ${model}` : ''}.`}>
      <SelectRow
        line="speech"
        label="Voice"
        options={list.map((v) => ({ value: v.id, label: `${v.name} · ${ACCENT[v.lang] ?? v.lang}, ${v.gender === 'male' ? 'male' : 'female'}` }))}
        value={voice}
        onChange={(id) => void useAiStore.getState().setVoice(id)}
        testId="voice-select"
      />
      <SliderRow line="seekforward" label="Speed" min={0.5} max={2} step={0.25} value={speed} format={(v) => `${v}×`} onChange={setSpeed} />
      <ActionRow line="volume" label="Preview" hint="One sentence in this voice and speed" action={preview === 'loading' ? 'Speaking…' : preview === 'playing' ? 'Stop' : 'Play'} busy={preview === 'loading'} onAction={() => void togglePreview()} testId="voice-preview" />
    </Group>
  );
}
