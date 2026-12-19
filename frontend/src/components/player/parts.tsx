/**
 * @file parts.tsx
 * @description The pieces the band, the phone capsule, the Now playing view and the phone sheet share: the art tile, the −15 / +30 buttons, the play button, the scrubber with chapter ticks, the speed and sleep pills, and the plain-words time helpers.
 * Used by: Band, PhoneCapsule, NowPlaying, NowPlayingSheet.
 */
/* eslint-disable react-refresh/only-export-components -- the text helpers are shared by the player surfaces and kept with the parts they describe */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { hueChipStyle } from '@frameer/lib/hues';
import { formatClock } from '@/lib/listen-passages';
import { seekTo, skip, togglePlay } from '@/lib/player/api';
import { sleepLabel } from '@/lib/player/sleep';
import { rateText } from '@/lib/player/speed';
import type { PlayerChapter, PlayerKind, PlayerState } from '@/lib/player/types';
import { FeedPattern } from '@/components/ui/FeedPattern';
import { StoryArt } from '@/components/ui/StoryArt';
import { storyOfEntry } from '@/lib/pictures/storyRef';
import { useFeedHue } from '@/stores/hues';
import { PillMenu } from './PillMenu';
import { SleepPanel, SpeedPanel } from './SpeedSleepMenus';
import type { Entry } from '@/types/api';

// ── Time, in words ──

/** "25 min left", "1 h 5 min left", "under a minute left": real time at the current rate. */
export function timeLeftText(position: number, duration: number, rate: number): string {
  if (!(duration > 0)) return '';
  const seconds = Math.max(0, (duration - position) / (rate || 1));
  if (seconds < 60) return 'under a minute left';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min left`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h left` : `${h} h ${m} min left`;
}

export { rateText };

/** "Long Wave · The selection · 25 min left" (an episode), "Circuit Notes · read aloud · paragraph 4 of 11" (a story). */
export function metaLine(player: PlayerState, extra: { paragraph?: { at: number; of: number } | null }): string {
  const show = player.entry?.feed?.title ?? '';
  const left = timeLeftText(player.position, player.duration, player.rate);
  if (player.kind === 'story') {
    const place = extra.paragraph && extra.paragraph.of > 0 ? `paragraph ${extra.paragraph.at} of ${extra.paragraph.of}` : 'voicing on your server';
    return [show, 'read aloud', place].filter(Boolean).join(' · ');
  }
  return [show, player.chapter?.title, left].filter(Boolean).join(' · ');
}

// ── Art ──

function letters(entry: Pick<Entry, 'feed'> | null): string {
  return (entry?.feed?.title ?? '').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase() || 'L';
}

/** The show's picture; without one a tile in the show's hue with its letters. A story read aloud gets its clay object on its feed's hue. */
export function Art({ entry, kind, size, radius = 10 }: { entry: Entry | null; kind: PlayerKind | null; size: number; radius?: number }) {
  const hue = useFeedHue(entry?.feed_id ?? '');
  const style: CSSProperties = { width: size, height: size, borderRadius: radius, fontSize: Math.round(size * 0.31) };
  const picture = (kind === 'video' ? entry?.image_url : null) || entry?.feed?.artwork_url;
  if (picture) {
    return (
      <span className="lh-art" style={style} aria-hidden="true">
        <img src={picture} alt="" decoding="async" loading="lazy" draggable={false} />
      </span>
    );
  }
  if (kind === 'story') {
    return (
      <span className="lh-art lh-art-story" style={style} aria-hidden="true">
        {entry && <StoryArt story={storyOfEntry(entry)} />}
      </span>
    );
  }
  return (
    <span className="lh-art lh-art-hue" style={{ ...style, ...hueChipStyle(hue) }} aria-hidden="true">
      <FeedPattern feedId={entry?.feed_id ?? ''} />
      <b>{letters(entry)}</b>
    </span>
  );
}

// ── Buttons ──

/** The 15 s and 30 s glyphs, drawn with their number inside. */
export function SkipGlyph({ seconds, size = 22 }: { seconds: 15 | 30; size?: number }) {
  const back = seconds === 15;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {back ? (
        <>
          <path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5" />
          <path d="M5 3.5v4h4" />
          <text x="12.5" y="15.2" fontSize="7" fontFamily="Geist, sans-serif" fontWeight="600" textAnchor="middle" fill="currentColor" stroke="none">15</text>
        </>
      ) : (
        <>
          <path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5" />
          <path d="M19 3.5v4h-4" />
          <text x="11.5" y="15.2" fontSize="7" fontFamily="Geist, sans-serif" fontWeight="600" textAnchor="middle" fill="currentColor" stroke="none">30</text>
        </>
      )}
    </svg>
  );
}

export function SkipButton({ seconds, size = 22, label }: { seconds: 15 | 30; size?: number; label?: string }) {
  const back = seconds === 15;
  const name = label ?? (back ? 'Back 15 seconds' : 'Forward 30 seconds');
  return (
    <button type="button" className="lh-pbtn lh-pbtn-skip" aria-label={name} title={name} data-words={back ? '−15 s' : '+30 s'} onClick={() => skip(back ? -15 : 30)} data-testid={back ? 'player-back' : 'player-forward'}>
      <SkipGlyph seconds={seconds} size={size} />
    </button>
  );
}

export function PlayButton({ playing, size = 38, icon = 18 }: { playing: boolean; size?: number; icon?: number }) {
  const name = playing ? 'Pause' : 'Play';
  return (
    <button type="button" className="lh-pbtn lh-pbtn-play" style={{ width: size, height: size }} aria-label={name} title={name} data-words={name} onClick={togglePlay} data-testid="player-play">
      <LineIcon name={playing ? 'pausesolid' : 'playsolid'} size={icon} inherit />
    </button>
  );
}

export function RatePill({ rate, className }: { rate: number; className?: string }) {
  return (
    <PillMenu title="Speed" trigger={(props) => (
      <button type="button" className={`lh-ppill ${className ?? ''}`} aria-label={`Speed ${rateText(rate)}`} title="Playback speed" data-testid="player-speed" {...props}>
        {rateText(rate)}
      </button>
    )}>
      {(close) => <SpeedPanel close={close} />}
    </PillMenu>
  );
}

/** Re-renders every 15 s while a timed sleep runs, so the pill's minutes stay true while paused (the label reads the clock when it renders). */
function useTick(running: boolean): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setTick((n) => n + 1), 15_000);
    return () => clearInterval(id);
  }, [running]);
}

export function SleepPill({ player, className }: { player: PlayerState; className?: string }) {
  useTick(player.sleep?.kind === 'minutes');
  const label = sleepLabel(player.sleep, player.kind);
  return (
    <PillMenu title="Sleep timer" trigger={(props) => (
      <button type="button" className={`lh-ppill ${className ?? ''}`} aria-pressed={player.sleep !== null} aria-label={`Sleep timer: ${label}`} title="Sleep timer" data-testid="player-sleep" {...props}>
        <LineIcon name="sleep" size={14} inherit />
        {player.sleep ? <span>{label}</span> : <span className="lh-ppill-quiet">Sleep</span>}
      </button>
    )}>
      {(close) => <SleepPanel close={close} />}
    </PillMenu>
  );
}

// ── Scrubber ──

export interface ScrubberProps {
  position: number;
  duration: number;
  chapters?: readonly PlayerChapter[];
  className?: string;
  /** Overrides the default seek (the player's `seekTo`). */
  onSeek?: (sec: number) => void;
  label?: string;
}

/** The position line with chapter ticks and a handle. Drag or click to seek; arrows seek 5 s. */
export function Scrubber({ position, duration, chapters = [], className, onSeek = seekTo, label = 'Position' }: ScrubberProps) {
  const track = useRef<HTMLSpanElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? position;
  const fraction = duration > 0 ? Math.min(1, Math.max(0, shown / duration)) : 0;

  const at = (clientX: number): number => {
    const rect = track.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || !(duration > 0)) return position;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * duration;
  };

  return (
    <span
      className={`lh-scrub ${className ?? ''}`}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(shown)}
      aria-valuetext={`${formatClock(shown)} of ${formatClock(duration)}`}
      data-testid="player-scrubber"
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        setDrag(at(e.clientX));
      }}
      onPointerMove={(e) => {
        if (drag !== null) setDrag(at(e.clientX));
      }}
      onPointerUp={(e) => {
        if (drag !== null) onSeek(at(e.clientX));
        setDrag(null);
      }}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          onSeek(position + 5);
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          e.stopPropagation();
          onSeek(position - 5);
        }
      }}
    >
      <span className="lh-scrub-track" ref={track}>
        <i className="lh-scrub-fill" style={{ width: `${fraction * 100}%` }} />
        {duration > 0
          ? chapters
              .filter((c) => c.t > 0 && c.t < duration)
              .map((c) => <i key={c.t} className="lh-scrub-tick" data-passed={c.t <= shown} style={{ left: `${(c.t / duration) * 100}%` }} />)
          : null}
        <i className="lh-scrub-thumb" style={{ left: `${fraction * 100}%` }} />
      </span>
    </span>
  );
}
