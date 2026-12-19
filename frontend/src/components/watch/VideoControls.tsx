/**
 * @file VideoControls.tsx
 * @description Our controls on the video: they fade in when the pointer moves over the video, when a control has focus and while the video is paused, and fade out after a few idle seconds while it plays (VideoHost decides; reduced motion and e-ink switch at once). Play and pause, back and forward 10 s, the scrubber (chapter ticks, hatched sponsor segments, a hover label with the time and chapter over the storyboard's picture of that moment), elapsed and total, the chapter's name in a chip at the top left (the bottom is where YouTube draws captions, so the name never lands on them), volume and mute, speed, captions (off unless asked for), the lights, Theater or Default, and full screen. YouTube's own controls stay off. A thin progress line runs along the bottom while the controls are hidden.
 * As on TV's picture: a paused video shows one big Play in the middle, and in full screen a line over the scrubber says what is on (the title and the channel), the time, and when the video ends at the speed it plays. It sits at the foot, not the top, because YouTube's own notices (a paid promotion) take the top left.
 * Used by: VideoHost (only over the stage slot).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { useClock } from '@/hooks/useClock';
import { clockOf } from '@/lib/clock';
import { endsAt } from '@/lib/youtube/ambient';
import { trackKey, trackLabel } from '@/lib/youtube/captions';
import { chapterIndexAt, chaptersFor, RATES, rateLabel } from '@/lib/youtube/chapters';
import { videoEngine, videoIdOf } from '@/lib/youtube/engine';
import { clock } from '@/lib/youtube/format';
import { toggleFullscreen } from '@/lib/youtube/fullscreen';
import { useVideoLayout } from '@/lib/youtube/layout';
import { useVideoStore } from '@/lib/youtube/store';
import { levelFor } from '@/lib/youtube/storyboard';
import { Scrubber } from './Scrubber';
import { useStoryboard } from './useStoryboard';
import { floatAway } from './open-video';
import { useShownTitle } from './useCalm';

/** In full screen: what is on, the time, and when it ends. */
function OnNow({ title, channel, duration, position, rate }: { title: string; channel: string; duration: number; position: number; rate: number }) {
  const now = useClock(15_000);
  const shown = useShownTitle(title).text;
  const ends = endsAt(duration, position, rate, now);
  return (
    <div className="wt-vc-on" data-testid="vc-on">
      <span className="wt-vc-on-text">
        <b>{shown}</b>
        {channel ? <span> · {channel}</span> : null}
      </span>
      <span className="wt-vc-on-clock">
        {clockOf(now)}
        {ends != null ? <span> · ends {clockOf(ends)}</span> : null}
      </span>
    </div>
  );
}

/** Stop a click on a control from reaching the layer under it (which toggles play). */
const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/** The CC menu: Off, then each track (automatic ones marked); a video without tracks says so. */
function CaptionPicker({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const tracks = useVideoStore((s) => s.captionTracks);
  const on = useVideoStore((s) => s.captions);
  const key = useVideoStore((s) => s.captionKey);
  const state = useVideoStore((s) => s.captionState);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement | null)?.closest?.('[data-testid="vc-captions"]')) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="wt-vc-pop wt-vc-pop-cc" role="menu" aria-label="Captions" data-testid="vc-captions-menu" onClick={stop}>
      <span className="wt-vc-pop-head">Captions</span>
      {tracks == null ? <span className="wt-vc-pop-note">Looking for captions…</span> : null}
      {tracks && tracks.length === 0 ? <span className="wt-vc-pop-note">This video has no captions.</span> : null}
      {tracks && tracks.length > 0 ? (
        <>
          <button type="button" role="menuitemradio" aria-checked={!on} onClick={() => { videoEngine.setCaptions(false); onClose(); }}>
            <span>Off</span>
            {!on ? <LineIcon name="check" size={14} /> : null}
          </button>
          {tracks.map((t) => {
            const picked = on && trackKey(t) === key;
            return (
              <button key={trackKey(t)} type="button" role="menuitemradio" aria-checked={picked} onClick={() => { videoEngine.setCaptionTrack(trackKey(t)); onClose(); }}>
                <span>{trackLabel(t)}</span>
                {picked ? <LineIcon name="check" size={14} /> : null}
              </button>
            );
          })}
          {state === 'youtube' ? <span className="wt-vc-pop-note">YouTube would not give us this track, so its own captions show.</span> : null}
        </>
      ) : null}
    </div>
  );
}

function SpeedPicker({ rate, onClose }: { rate: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement | null)?.closest?.('[data-testid="vc-speed"]')) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="wt-vc-pop" role="menu" aria-label="Speed" data-testid="vc-speed-menu" onClick={stop}>
      <span className="wt-vc-pop-head">Speed</span>
      {[...RATES].reverse().map((r) => (
        <button
          key={r}
          type="button"
          role="menuitemradio"
          aria-checked={Math.abs(r - rate) < 0.01}
          onClick={() => {
            videoEngine.setRate(r);
            onClose();
          }}
        >
          <span>{r === 1 ? 'Normal' : rateLabel(r)}</span>
          {Math.abs(r - rate) < 0.01 ? <LineIcon name="check" size={14} /> : null}
        </button>
      ))}
    </div>
  );
}

export function VideoControls({ phone, onMenu }: { phone?: boolean; onMenu?: (open: boolean) => void }) {
  const entry = useVideoStore((s) => s.entry);
  const playing = useVideoStore((s) => s.playing);
  const position = useVideoStore((s) => s.position);
  const duration = useVideoStore((s) => s.duration) || entry?.duration || 0;
  const rate = useVideoStore((s) => s.rate);
  const volume = useVideoStore((s) => s.volume);
  const muted = useVideoStore((s) => s.muted);
  const captions = useVideoStore((s) => s.captions);
  const segments = useVideoStore((s) => s.segments);
  const fullscreen = useVideoStore((s) => s.fullscreen);
  const ready = useVideoStore((s) => s.ready);
  const layout = useVideoLayout((s) => s.layout);
  const lights = useVideoLayout((s) => s.lights);
  const board = useStoryboard(entry ? videoIdOf(entry) : null);
  const preview = phone ? null : levelFor(board?.levels, 150);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [ccOpen, setCcOpen] = useState(false);
  const captionState = useVideoStore((s) => s.captionState);
  const chapters = useMemo(() => chaptersFor(entry), [entry]);
  const index = chapterIndexAt(chapters, position);
  const chapter = index >= 0 ? chapters[index] : null;
  const silent = muted || volume === 0;

  useEffect(() => onMenu?.(speedOpen || ccOpen), [speedOpen, ccOpen, onMenu]);
  // A different video closes the speed menu.
  const entryId = entry?.id;
  const [seenEntryId, setSeenEntryId] = useState(entryId);
  if (seenEntryId !== entryId) {
    setSeenEntryId(entryId);
    setSpeedOpen(false);
    setCcOpen(false);
  }

  return (
    <>
      {ready && !playing ? (
        <button type="button" className="wt-vc-bigplay" aria-label="Play (Space)" title="Play (Space)" onClick={(e) => {
            stop(e);
            videoEngine.play();
          }} onDoubleClick={stop} data-testid="vc-bigplay">
          <LineIcon name="playsolid" size={30} inherit />
        </button>
      ) : null}
      {chapter ? (
        <span className="wt-vc-chip" data-testid="vc-chapter">
          {chapter.title}
        </span>
      ) : null}
      <div className="wt-vc" data-testid="video-controls" onClick={stop} onDoubleClick={stop}>
        {fullscreen && entry ? <OnNow title={entry.title} channel={entry.feed?.title ?? ''} duration={duration} position={position} rate={rate} /> : null}
        <Scrubber position={position} duration={duration} chapters={chapters} segments={segments} onSeek={(s) => videoEngine.seek(s)} tone="dark" preview={preview} />
        <div className="wt-vc-row">
          <button type="button" className="wt-vc-btn wt-vc-play" aria-label={playing ? 'Pause (Space)' : 'Play (Space)'} title={playing ? 'Pause (Space)' : 'Play (Space)'} onClick={() => videoEngine.toggle()} data-testid="vc-play">
            <LineIcon name={playing ? 'pausesolid' : 'playsolid'} size={18} inherit />
          </button>
          <button type="button" className="wt-vc-btn" aria-label="Back 10 seconds (J)" title="Back 10 seconds (J)" onClick={() => videoEngine.seekBy(-10)}>
            <LineIcon name="seekback" size={18} inherit />
            <i className="wt-vc-ten">10</i>
          </button>
          <button type="button" className="wt-vc-btn" aria-label="Forward 10 seconds (L)" title="Forward 10 seconds (L)" onClick={() => videoEngine.seekBy(10)}>
            <LineIcon name="seekforward" size={18} inherit />
            <i className="wt-vc-ten">10</i>
          </button>
          {phone ? null : (
            <span className="wt-vc-vol">
              <button type="button" className="wt-vc-btn" aria-label={silent ? 'Unmute (M)' : 'Mute (M)'} title={silent ? 'Unmute (M)' : 'Mute (M)'} onClick={() => videoEngine.toggleMute()} data-testid="vc-mute">
                <LineIcon name={silent ? 'volumeoff' : 'volume'} size={18} inherit />
              </button>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={silent ? 0 : volume}
                aria-label="Volume"
                aria-valuetext={`${silent ? 0 : volume} percent`}
                onChange={(e) => videoEngine.setVolume(Number(e.target.value))}
                style={{ '--wt-vol': `${silent ? 0 : volume}%` } as React.CSSProperties}
              />
            </span>
          )}
          <span className="wt-vc-time">
            {clock(position)} <span aria-hidden="true">/</span> {duration ? clock(duration) : '--:--'}
          </span>
          <span className="wt-vc-fill" />
          <button
            type="button"
            className="wt-vc-btn wt-vc-word"
            aria-haspopup="menu"
            aria-expanded={speedOpen}
            aria-label={`Speed, ${rateLabel(rate)}`}
            title="Speed ([ and ])"
            onClick={() => { setCcOpen(false); setSpeedOpen((o) => !o); }}
            data-testid="vc-speed"
          >
            {rateLabel(rate)}
          </button>
          <button type="button" className="wt-vc-btn wt-vc-word wt-vc-cc" aria-haspopup="menu" aria-expanded={ccOpen} aria-pressed={captions && captionState !== 'none'} aria-label="Captions (C)" title={captions ? 'Captions on (C)' : 'Captions off (C)'} onClick={() => { setSpeedOpen(false); setCcOpen((o) => !o); }} data-testid="vc-captions">
            CC
          </button>
          {phone || fullscreen ? null : (
            <button type="button" className="wt-vc-btn" aria-pressed={lights} aria-label={lights ? 'Lights up (D)' : 'Lights down (D)'} title={lights ? 'Lights up (D)' : 'Lights down (D)'} onClick={() => useVideoLayout.getState().toggleLights()} data-testid="vc-lights">
              <LineIcon name="lights" size={18} inherit />
            </button>
          )}
          {phone || fullscreen ? null : (
            <button
              type="button"
              className="wt-vc-btn"
              aria-label={layout === 'theater' ? 'Default view (T)' : 'Theater view (T)'}
              title={layout === 'theater' ? 'Default view (T)' : 'Theater view (T)'}
              onClick={() => useVideoLayout.getState().toggle()}
              data-testid="vc-layout"
            >
              <LineIcon name={layout === 'theater' ? 'defaultplayer' : 'theater'} size={18} inherit />
            </button>
          )}
          {phone || fullscreen ? null : (
            <button type="button" className="wt-vc-btn" aria-label="Picture-in-picture: float the video and go back (P)" title="Picture-in-picture: the video floats over the app (P)" onClick={floatAway} data-testid="vc-float">
              <LineIcon name="dockfloat" size={18} inherit />
            </button>
          )}
          <button type="button" className="wt-vc-btn" aria-label={fullscreen ? 'Leave full screen (F)' : 'Full screen (F)'} title={fullscreen ? 'Leave full screen (F)' : 'Full screen (F)'} onClick={() => toggleFullscreen()} data-testid="vc-fullscreen">
            <LineIcon name={fullscreen ? 'exitfull' : 'fullview'} size={18} inherit />
          </button>
        </div>
      </div>
      {ccOpen ? <CaptionPicker onClose={() => setCcOpen(false)} /> : null}
      {speedOpen ? <SpeedPicker rate={rate} onClose={() => setSpeedOpen(false)} /> : null}
      <span className="wt-vc-line" aria-hidden="true">
        <b style={{ width: `${duration > 0 ? Math.min(100, (position / duration) * 100) : 0}%` }} />
      </span>
    </>
  );
}
