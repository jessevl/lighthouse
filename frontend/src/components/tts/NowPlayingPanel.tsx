/**
 * @file NowPlayingPanel.tsx
 * @description The story side of Now playing: what is specific to speech. `StoryPassages` is the story text with the spoken passage lit (click one to jump to it), `StorySections` lists the story's headings, and `VoiceChip` picks the computer voice (Compass's, marked with the AI spark). The player's own controls, scrubber and sleep timer are components/player; this file only holds the parts that read the TTS store.
 * Used by: components/player/NowPlaying, components/player/NowPlayingSheet.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useOpenSettings } from '@/components/settings/useSettingsRoute';
import { setSheetOpen } from '@/lib/player/store';
import { currentSectionIndex, elapsedSeconds, extractHeadings, formatClock, sectionsFor } from '@/lib/listen-passages';
import { AiSpark } from '@frameer/components/ui/ai';
import { useTTSStore } from '@/stores/tts';
import { useAiStore, voiceLang } from '@/stores/ai';
import './listen.css';

/** The story text, passage by passage, the spoken one lit and the earlier ones quiet. */
export function StoryPassages() {
  const passages = useTTSStore((s) => s.pendingPassages);
  const at = useTTSStore((s) => s.currentChunkIndex);
  const rendered = useTTSStore((s) => s.chunks.length);
  const jump = useTTSStore((s) => s.jumpToPassage);
  const lit = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    lit.current?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  if (passages.length === 0) return <p className="lh-np-empty">Getting the story ready.</p>;
  return (
    <div className="lh-np-text" data-testid="story-passages">
      {passages.map((text, i) => (
        <p
          key={i}
          ref={i === at ? lit : undefined}
          className="lh-np-passage"
          data-state={i === at ? 'lit' : i < at ? 'past' : 'ahead'}
          data-playable={i < rendered ? 'true' : undefined}
          onClick={() => i < rendered && jump(i)}
        >
          {text}
        </p>
      ))}
    </div>
  );
}

/** The story's headings with their times; click to jump. Nothing when the story has none. */
export function StorySections({ html }: { html: string }) {
  const pendingPassages = useTTSStore((s) => s.pendingPassages);
  const durations = useTTSStore((s) => s.durations);
  const currentChunkIndex = useTTSStore((s) => s.currentChunkIndex);
  const speed = useTTSStore((s) => s.speed);
  const jump = useTTSStore((s) => s.jumpToPassage);
  const sections = useMemo(() => {
    const found = sectionsFor(extractHeadings(html), pendingPassages);
    if (found.length > 0 && found[0].passageIndex > 0) found.unshift({ title: 'Introduction', passageIndex: 0 });
    return found;
  }, [html, pendingPassages]);
  if (sections.length === 0) return null;
  const here = currentSectionIndex(sections, Math.max(0, currentChunkIndex));
  return (
    <div className="lh-np-sections" data-testid="listen-sections">
      <div className="lh-np-kicker">Sections<span>from the headings</span></div>
      {sections.map((section, i) => (
        <button key={`${section.passageIndex}-${i}`} type="button" className="lh-np-chapter" data-on={i === here ? 'true' : undefined} aria-current={i === here ? 'true' : undefined} onClick={() => jump(section.passageIndex)}>
          <span>{formatClock(elapsedSeconds(pendingPassages, durations, section.passageIndex, 0) / (speed || 1))}</span>
          <span>{section.title}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The computer voice, marked with the AI spark, with a menu of eight voices for the story's language and a way to the full list in
 * Settings, Speech (it leaves the phone's Now playing sheet for that page).
 */
export function VoiceChip() {
  const voices = useAiStore((s) => s.status?.voices);
  const spoken = useTTSStore((s) => s.voice);
  const lang = useMemo(() => {
    const v = voices?.find((x) => x.id === spoken);
    return v ? voiceLang(v) : 'en';
  }, [voices, spoken]);
  const voice = useAiStore((s) => s.status?.voice_by_lang?.[lang] ?? '');
  const [open, setOpen] = useState(false);
  const openSettings = useOpenSettings();
  const list = useMemo(() => (voices ?? []).filter((v) => voiceLang(v) === lang).slice(0, 8), [voices, lang]);
  const voiceName = voices?.find((v) => v.id === voice)?.name ?? voice;
  const model = useAiStore((s) => s.status?.models.voice);
  return (
    <span className="lh-np-voice">
      <button type="button" className="lh-ppill" aria-pressed={open} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} title={`Spoken on your server by Compass${model ? ` (${model})` : ''}`} data-testid="listen-voice">
        <AiSpark size={12} /> Computer voice{voiceName ? ` · ${voiceName}` : ''}
      </button>
      {open ? (
        <div className="lh-np-menu" role="menu" aria-label="Voice">
          {list.map((v) => (
            <button key={v.id} type="button" role="menuitemradio" aria-checked={v.id === voice} onClick={() => { void useAiStore.getState().setVoice(v.id); setOpen(false); }}>
              {v.name}
            </button>
          ))}
          <button type="button" role="menuitem" onClick={() => { setOpen(false); setSheetOpen(false); openSettings('speech'); }}>More voices…</button>
        </div>
      ) : null}
    </span>
  );
}
