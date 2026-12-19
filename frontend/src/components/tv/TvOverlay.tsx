/**
 * @file TvOverlay.tsx
 * @description The controls on the picture, inside TvHost's layer so they are there in full screen too. They are the
 * video's controls (VideoControls; the same classes in watch.css), so the two pages share one look: in full screen a
 * line saying what is on (the programme, the channel, the time and when it ends); the programme's progress where the
 * video has its scrubber; then play, the channel down and up where the video seeks, the sound and its slider, Live
 * with the programme's times and time left, and on the right captions (when the stream has them), the sleep timer,
 * favourite, the lights, the system's picture-in-picture window, float (desktop) and full screen. In the middle, while
 * tuning, the channel's logo as an ident; a channel off air says so and offers to try again or go on; a paused picture
 * shows the video's big Play. Short notes from the keys ("Volume 60%", "Channel 1–") show at the top for a moment.
 * It shows while the pointer moves over the picture (TvHost tells it), for a few seconds after a channel change, and
 * whenever the picture is not simply playing; it fades away otherwise (and in full screen the pointer hides with it).
 * A narrow picture (the phone, a small window) keeps the essentials (tv.css).
 * Used by: components/tv/TvHost.
 */
import { useCallback, useEffect, useState } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { useVideoLayout } from '@/lib/youtube/layout';
import { tvEngine, useTvStore, type SleepChoice } from '@/lib/tv/engine';
import { clockOf, detailOf, leftText, nowNext, progressOf, spanOf } from '@/lib/tv/guide';
import { TvLogo } from './TvLogo';
import { useClock } from '@/hooks/useClock';

const BANNER_MS = 4000;
const TOAST_MS = 1800;

function Btn({ label, icon, onClick, pressed, className = '', testId }: { label: string; icon: string; onClick(): void; pressed?: boolean; className?: string; testId?: string }) {
  return (
    <button type="button" className={`wt-vc-btn ${className}`} onClick={onClick} aria-label={label} title={label} aria-pressed={pressed} data-testid={testId}>
      <LineIcon name={icon as never} size={18} inherit />
    </button>
  );
}

const SLEEP_CHOICES: { choice: SleepChoice | null; label: string }[] = [
  { choice: null, label: 'Off' },
  { choice: 15, label: '15 min' },
  { choice: 30, label: '30 min' },
  { choice: 60, label: '1 hour' },
  { choice: 'programme', label: 'End of this programme' },
];

function SleepMenu({ onClose, hasProgramme }: { onClose(): void; hasProgramme: boolean }) {
  const sleep = useTvStore((s) => s.sleep);
  // Escape or a press anywhere else closes it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.('.tv-sleep-pop, [data-testid="tv-sleep"]')) onClose();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [onClose]);
  return (
    <div className="wt-vc-pop tv-sleep-pop" role="menu" aria-label="Sleep timer">
      <span className="wt-vc-pop-head">{sleep ? `Off at ${clockOf(sleep.at)}` : 'Sleep timer'}</span>
      {SLEEP_CHOICES.map(({ choice, label }) => (
        <button
          key={label}
          type="button"
          role="menuitemradio"
          aria-checked={(sleep?.choice ?? null) === choice}
          disabled={choice === 'programme' && !hasProgramme}
          onClick={() => {
            tvEngine.setSleep(choice);
            onClose();
          }}
        >
          <span>{label}</span>
          {(sleep?.choice ?? null) === choice ? <LineIcon name="check" size={14} /> : null}
        </button>
      ))}
    </div>
  );
}

export function TvOverlay({ shown, phone, onFloat }: { shown: boolean; phone: boolean; onFloat?: () => void }) {
  const channel = useTvStore((s) => s.channel);
  const playing = useTvStore((s) => s.playing);
  const waiting = useTvStore((s) => s.waiting);
  const failed = useTvStore((s) => s.failed);
  const muted = useTvStore((s) => s.muted);
  const volume = useTvStore((s) => s.volume);
  const hasCaptions = useTvStore((s) => s.hasCaptions);
  const captions = useTvStore((s) => s.captions);
  const sleep = useTvStore((s) => s.sleep);
  const fullscreen = useTvStore((s) => s.fullscreen);
  const pip = useTvStore((s) => s.pip);
  const typed = useTvStore((s) => s.typed);
  const lights = useVideoLayout((s) => s.lights);
  const favourite = useTvStore((s) => !!s.channel && s.favourites.includes(s.channel.id));
  const programmes = useTvStore((s) => (s.channel ? s.guide?.programmes[s.channel.id] : undefined));
  const now = useClock(15_000);
  const [menu, setMenu] = useState(false);
  const closeMenu = useCallback(() => setMenu(false), []);
  // A channel change shows everything for a few seconds; a note from a key shows for a moment.
  const [banner, setBanner] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let bannerTimer = 0;
    let noteTimer = 0;
    const unsubscribe = useTvStore.subscribe((s, prev) => {
      if (s.channel && s.channel.id !== prev.channel?.id) {
        setBanner(true);
        window.clearTimeout(bannerTimer);
        bannerTimer = window.setTimeout(() => setBanner(false), BANNER_MS);
      }
      if (s.toast && s.toast !== prev.toast) {
        setNote(s.toast.text);
        window.clearTimeout(noteTimer);
        noteTimer = window.setTimeout(() => setNote(null), TOAST_MS);
      }
    });
    return () => {
      unsubscribe();
      window.clearTimeout(bannerTimer);
      window.clearTimeout(noteTimer);
    };
  }, []);

  if (!channel) return null;
  const visible = shown || menu || banner || failed || waiting || !playing || !!note || !!typed;
  const { now: on } = nowNext(programmes, now);
  const number = tvEngine.numberOf(channel.id);
  const detail = on ? detailOf(on) : '';

  const silent = muted || volume === 0;
  const left = on ? leftText(on, now) : '';
  return (
    <div className="tv-osd" data-shown={visible || undefined} data-testid="tv-osd">
      <div className="tv-osd-mid">
        {failed ? (
          <div className="tv-osd-fail" role="status">
            <p>{channel.name} is not playing right now.</p>
            <p className="tv-osd-fail-why">It may be off air, or in a form this browser cannot play.</p>
            <div>
              <button type="button" className="tv-osd-pill" onClick={() => tvEngine.tune(channel)}>
                Try again
              </button>
              <button type="button" className="tv-osd-pill" onClick={() => tvEngine.zap(1)}>
                Next channel
              </button>
            </div>
          </div>
        ) : waiting ? (
          <div className="tv-ident" role="status">
            <TvLogo channel={channel} size="lg" />
            <span>Tuning in to {channel.name}</span>
          </div>
        ) : null}
      </div>
      {/* Centred on the whole picture, as the video's. */}
      {!failed && !waiting && !playing ? (
        <button type="button" className="wt-vc-bigplay" onClick={() => tvEngine.toggle()} aria-label="Play (Space)" title="Play (Space)">
          <LineIcon name="playsolid" size={30} inherit />
        </button>
      ) : null}

      {typed ? (
        <span className="wt-vc-note" data-typed="true" role="status">
          Channel {typed}–
        </span>
      ) : note ? (
        <span className="wt-vc-note" role="status">
          {note}
        </span>
      ) : null}

      {menu ? <SleepMenu onClose={closeMenu} hasProgramme={!!on} /> : null}

      <div className="wt-vc tv-vc">
        {fullscreen ? (
          <div className="wt-vc-on">
            <span className="wt-vc-on-text">
              <b>{on?.title ?? channel.name}</b>
              <span>
                {' · '}
                {number ? `${number} ` : ''}
                {channel.name}
                {detail ? ` · ${detail}` : ''}
              </span>
            </span>
            <span className="wt-vc-on-clock">
              {clockOf(now)}
              {on ? <span> · ends {clockOf(on.stop)}</span> : null}
            </span>
          </div>
        ) : null}
        <div className="wt-scrub tv-scrub" data-tone="dark" aria-hidden="true">
          <span className="wt-scrub-track">
            <span className="wt-scrub-fill" style={{ width: `${on ? progressOf(on, now) * 100 : 100}%` }} />
          </span>
        </div>
        <div className="wt-vc-row">
          <button type="button" className="wt-vc-btn wt-vc-play" onClick={() => tvEngine.toggle()} aria-label={playing ? 'Pause (Space)' : 'Play (Space)'} title={playing ? 'Pause (Space)' : 'Play (Space)'} data-testid="tv-play">
            <LineIcon name={playing ? 'pausesolid' : 'playsolid'} size={18} inherit />
          </button>
          <Btn label="Previous channel (↑)" icon="chevup" onClick={() => tvEngine.zap(-1)} />
          <Btn label="Next channel (↓)" icon="chevdown" onClick={() => tvEngine.zap(1)} />
          {phone ? null : (
            <span className="wt-vc-vol">
              <Btn label={silent ? 'Unmute (M)' : 'Mute (M)'} icon={silent ? 'volumeoff' : 'volume'} onClick={() => tvEngine.toggleMute()} />
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={silent ? 0 : Math.round(volume * 100)}
                onChange={(e) => tvEngine.setVolume(Number(e.target.value) / 100, true)}
                aria-label="Volume"
                aria-valuetext={silent ? 'Sound off' : `${Math.round(volume * 100)} percent`}
                style={{ '--wt-vol': `${silent ? 0 : Math.round(volume * 100)}%` } as React.CSSProperties}
              />
            </span>
          )}
          <span className="wt-vc-time">
            <span className="tv-live" data-on={playing || undefined}>
              Live
            </span>
            {on ? ` ${spanOf(on)}${left ? ` · ${left}` : ''}` : ''}
            {on && !phone && !fullscreen ? <span className="wt-vc-chapter tv-osd-extra"> · {on.title}</span> : null}
          </span>
          <span className="wt-vc-fill" />
          {hasCaptions ? (
            <button type="button" className="wt-vc-btn wt-vc-word wt-vc-cc" aria-pressed={captions} aria-label="Captions (C)" title={captions ? 'Captions on (C)' : 'Captions off (C)'} onClick={() => tvEngine.toggleCaptions()}>
              CC
            </button>
          ) : null}
          <Btn label={sleep ? `Sleep timer, off at ${clockOf(sleep.at)} (S)` : 'Sleep timer (S)'} icon="sleep" onClick={() => setMenu((m) => !m)} pressed={!!sleep} testId="tv-sleep" />
          <Btn label={favourite ? 'Remove from favourites' : 'Add to favourites'} icon="star" onClick={() => tvEngine.toggleFavourite()} pressed={favourite} className="tv-osd-extra tv-osd-star" />
          {phone || fullscreen ? null : <Btn label={lights ? 'Lights up (D)' : 'Lights down (D)'} icon="lights" onClick={() => tvEngine.toggleLights()} pressed={lights} className="tv-osd-extra" />}
          {tvEngine.canPip() ? <Btn label={pip ? 'Leave picture in picture (I)' : 'Picture in picture (I)'} icon="pip" onClick={() => tvEngine.togglePip()} pressed={pip} className="tv-osd-extra" /> : null}
          {onFloat && !fullscreen ? <Btn label="Float and go on browsing (P)" icon="dockpill" onClick={onFloat} className="tv-osd-extra" testId="tv-float-button" /> : null}
          <Btn label={fullscreen ? 'Leave full screen (F)' : 'Full screen (F)'} icon={fullscreen ? 'exitfull' : 'fullview'} onClick={() => tvEngine.toggleFullscreen()} testId="tv-fullscreen" />
        </div>
      </div>
    </div>
  );
}
