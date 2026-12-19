/**
 * @file Band.tsx
 * @description The band: the one now-playing strip under the stage, spanning pane and stage. It appears only once something has played (this session, or the last item brought back after a reload when it played in the last 12 hours); Up next waiting does not bring it. Otherwise it renders null, so its slot in the shell is empty. Four states share one height and one set of controls: an episode (art, chapter, honest time left), a story read aloud (the paragraph, "Open story"), a video shrunk (a 16:9 thumbnail slot the iframe sits over, "Back to video") and e-ink (flat, no art, words for buttons, the time refreshed every 30 s).
 * Two buttons close the row: Shrink to the corner folds it into a pill at the stage's bottom-right corner (art, play/pause, time left, Play in the bar; remembered on this device), and × stops playback and puts the band away until the next play. A video also offers Float (the floating window, FloatPlayer, which a video goes to by default and which the band then leaves alone); every switch is drawn as the place it goes to (lib/player/dock). The band also stays out of the way while the same item is open full size: Now playing in Listen, or the video's page in Watch.
 * Contract: `<div data-band data-kind data-playing>` inside the shell's `[data-band-slot]` (the pill adds `data-mini`); the thumbnail box is `[data-video-slot="band"]`, in the band and in the pill (VideoHost sits over it for a video). The open button calls `openNowPlaying()`, which opens the video's page for a video.
 * Used by: DesktopShell.
 */
/* eslint-disable react-refresh/only-export-components -- useOpenFullSize is the band's own hook, kept beside it */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { formatClock } from '@/lib/listen-passages';
import { dismissPlayer, openNowPlaying, seekTo, setDockView, skip, togglePlay, useDockView, usePlayerChapters, usePlayerState } from '@/lib/player/api';
import { useEntriesStore } from '@/stores/entries';
import { useMediaStore } from '@/stores/media';
import { useSettingsStore } from '@/stores/settings';
import { Art, metaLine, PlayButton, RatePill, Scrubber, SkipButton, SleepPill, timeLeftText } from './parts';
import { backToVideo, openStory, usePlayerExtras } from './usePlayerExtras';
import './player.css';
import type { PlayerKind } from '@/lib/player/types';
import type { Entry } from '@/types/api';

/** E-ink shows a position at most 30 s old: one tick per half minute, and a fresh one on play, pause or a new item. */
function useSlowPosition(position: number, enabled: boolean, key: string): number {
  const live = useRef(position);
  useLayoutEffect(() => {
    live.current = position;
  });
  const [snap, setSnap] = useState(position);
  useEffect(() => {
    if (!enabled) return;
    setSnap(live.current);
    const id = setInterval(() => setSnap(live.current), 30_000);
    return () => clearInterval(id);
  }, [enabled, key]);
  return enabled ? snap : position;
}

/** The item is already open full size: Now playing in Listen, or its own page in Watch. */
export function useOpenFullSize(entryId: string | undefined, isVideo: boolean): boolean {
  const mediaType = useEntriesStore((s) => s.mediaType);
  const listenView = useMediaStore((s) => s.listenView.name);
  const watchName = useMediaStore((s) => s.watchView.name);
  const watchEntry = useMediaStore((s) => s.watchView.entryId);
  if (mediaType === 'listen' && listenView === 'now' && !isVideo) return true;
  return mediaType === 'watch' && watchName === 'video' && entryId != null && watchEntry === entryId;
}

/** Minimise and close, at the end of the band. */
function EndButtons({ title }: { title: string }) {
  return (
    <span className="lh-band-ends">
      <button type="button" className="lh-pbtn lh-band-end" onClick={() => setDockView('pill')} aria-label="Shrink to the corner" title="Shrink to the corner" data-words="Minimise" data-testid="band-minimise">
        <LineIcon name="dockpill" size={17} inherit />
      </button>
      <button type="button" className="lh-pbtn lh-band-end" onClick={dismissPlayer} aria-label={`Stop ${title} and close the player`} title="Stop and close" data-words="Close" data-testid="band-close">
        <LineIcon name="close" size={16} inherit />
      </button>
    </span>
  );
}

/** The video's slot (VideoHost lays the player over it). Until the player is there (a video restored paused after a
 * reload) it shows the video's thumbnail instead of an empty box. */
function BandThumb({ entry, kind }: { entry: Entry | null; kind: PlayerKind | null }) {
  const thumb = kind === 'video' ? entry?.image_url : null;
  return (
    <span className="lh-band-thumb" data-video-slot="band">
      {thumb && <img src={thumb} alt="" decoding="async" draggable={false} />}
    </span>
  );
}

export function Band() {
  const player = usePlayerState();
  const chapters = usePlayerChapters();
  const eink = useSettingsStore((s) => s.einkMode);
  const view = useDockView();
  const minimised = view === 'pill';
  const extras = usePlayerExtras(player.kind === 'story');
  const slow = useSlowPosition(player.position, eink, `${player.item?.id}:${player.playing}`);
  const fullSize = useOpenFullSize(player.entry?.id, player.kind === 'video');
  // A floating video is the floating window's (FloatPlayer); the band stays out of its way.
  if (!player.item || fullSize || (view === 'float' && !eink)) return null;

  const { kind, entry } = player;
  const title = entry?.title ?? player.item.title;
  const meta = metaLine(eink ? { ...player, position: slow } : player, extras);
  const reads = kind === 'story';
  const left = timeLeftText(eink ? slow : player.position, player.duration, player.rate);

  if (minimised) {
    return (
      <div className="lh-band-mini" data-band data-mini="true" data-kind={kind ?? undefined} data-playing={player.playing} data-testid="band" role="group" aria-label={`Player: ${title}`}>
        {kind === 'video' ? (
          <BandThumb entry={entry} kind={kind} />
        ) : eink ? null : (
          <button type="button" className="lh-band-mini-art" onClick={openNowPlaying} aria-label={`Open ${title}`} title={title} tabIndex={-1}>
            <Art entry={entry} kind={kind} size={34} radius={9} />
          </button>
        )}
        <PlayButton playing={player.playing} size={32} icon={14} />
        <button type="button" className="lh-band-mini-left" onClick={openNowPlaying} title={title} aria-label={`Open ${title}${left ? `, ${left}` : ''}`}>
          {left || (player.playing ? 'Playing' : 'Paused')}
        </button>
        {kind === 'video' ? (
          <button type="button" className="lh-pbtn lh-band-end" onClick={() => setDockView('float')} aria-label="Float the video" title="Float the video" data-words="Float" data-testid="band-float">
            <LineIcon name="dockfloat" size={17} inherit />
          </button>
        ) : null}
        <button type="button" className="lh-pbtn lh-band-end" onClick={() => setDockView('bar')} aria-label="Play in the bar" title="Play in the bar" data-words="Open" data-testid="band-expand">
          <LineIcon name="dockbar" size={17} inherit />
        </button>
      </div>
    );
  }

  if (eink) {
    return (
      <div className="lh-band" data-band data-kind={kind ?? undefined} data-playing={player.playing} data-eink="true" data-testid="band">
        <BandThumb entry={entry} kind={kind} />
        <button type="button" className="lh-band-open" onClick={openNowPlaying} aria-label={`Open ${title}`}>
          <span className="lh-band-title">{[entry?.feed?.title, player.chapter?.title ?? title].filter(Boolean).join(' · ')}</span>
          <span className="lh-band-meta">{[left, 'updated every 30 s'].filter(Boolean).join(' · ')}</span>
        </button>
        <button type="button" className="lh-pbtn lh-pbtn-word" onClick={togglePlay} data-testid="player-play" aria-label={player.playing ? 'Pause' : 'Play'}>
          {player.playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" className="lh-pbtn lh-pbtn-word" onClick={() => skip(30)} aria-label="Forward 30 seconds" data-testid="player-forward">
          +30 s
        </button>
        <button type="button" className="lh-pbtn lh-pbtn-word" onClick={kind === 'video' ? () => backToVideo(entry) : reads ? () => openStory(entry) : openNowPlaying}>
          {kind === 'video' ? 'Back to video' : reads ? 'Open story' : 'Open'}
        </button>
        <EndButtons title={title} />
      </div>
    );
  }

  return (
    <div className="lh-band" data-band data-kind={kind ?? undefined} data-playing={player.playing} data-testid="band">
      <BandThumb entry={entry} kind={kind} />
      {kind !== 'video' ? (
        <button type="button" className="lh-band-art" onClick={openNowPlaying} aria-label={`Open ${title}`} tabIndex={-1}>
          <Art entry={entry} kind={kind} size={42} radius={10} />
        </button>
      ) : null}
      <button type="button" className="lh-band-open" onClick={openNowPlaying} aria-label={`Open ${title}`} title={kind === 'video' ? 'Open the video' : 'Open Now playing'}>
        <span className="lh-band-title" data-serif={reads ? 'true' : undefined}>{title}</span>
        <span className="lh-band-meta">{meta}</span>
      </button>
      <span className="lh-band-controls">
        <SkipButton seconds={15} size={20} />
        <PlayButton playing={player.playing} size={38} icon={18} />
        <SkipButton seconds={30} size={20} />
      </span>
      <span className="lh-band-scrub">
        <span className="lh-band-time lh-band-time-now" data-testid="player-elapsed">{formatClock(player.position)}</span>
        <Scrubber position={player.position} duration={player.duration} chapters={chapters} onSeek={seekTo} />
        <span className="lh-band-time" data-testid="player-left">{player.duration > 0 ? `−${formatClock(Math.max(0, (player.duration - player.position) / (player.rate || 1)))}` : ''}</span>
      </span>
      <RatePill rate={player.rate} />
      <SleepPill player={player} />
      {kind === 'video' ? (
        <>
          <button type="button" className="lh-pbtn lh-band-end" onClick={() => setDockView('float')} aria-label="Float the video" title="Float the video" data-testid="band-float">
            <LineIcon name="dockfloat" size={17} inherit />
          </button>
          <button type="button" className="lh-ppill" onClick={() => backToVideo(entry)} data-testid="player-back-to-video">
            Back to video
          </button>
        </>
      ) : reads ? (
        <button type="button" className="lh-ppill" onClick={() => openStory(entry)} data-testid="player-open-story">
          Open story
        </button>
      ) : (
        <button type="button" className="lh-pbtn lh-band-chev" onClick={openNowPlaying} aria-label="Open Now playing" title="Open Now playing" data-testid="band-open">
          <LineIcon name="chevup" size={16} inherit />
        </button>
      )}
      <span className="lh-band-sep" aria-hidden="true" />
      <EndButtons title={title} />
    </div>
  );
}
