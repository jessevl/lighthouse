/**
 * @file FloatPlayer.tsx
 * @description The floating window: a video away from its page, in a 16:9 window big enough to watch (about a third
 * of the window's width, 360 to 640 px; lib/player/dock), in a corner of the window. It is the largest of the three
 * places a video shows away from its page (then the band's bar, then the pill) and the one a video goes to by
 * default. The window is `[data-video-slot="float"]`: VideoHost lays the one YouTube player over it, so nothing
 * reloads when the video moves between the page, the window, the bar and the pill.
 * Its controls show while the pointer is over it, while a key is in it, or while the video is paused: the switches at
 * the top right, each drawn as the place it goes to (Back to the video's page, Play in the bar, Shrink to the corner,
 * Stop and close), Play with back 15 s and forward 30 s in the middle, and the scrubber with the time left at the
 * foot. A click plays or pauses; a drag moves the window and it settles in the nearest corner (remembered on this
 * device). Desktop only, never under e-ink (Watch is hidden there). It is portalled to `body`: inside the app's frame
 * (a stacking context of its own) it would lie under VideoHost's layer.
 * The window itself is `FloatFrame`, which live TV's floating window (components/tv/TvFloat) shares.
 * Used by: DesktopShell, components/tv/TvFloat (FloatFrame).
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LineIcon } from '@/icons/LineIcon';
import { floatWidth, nearestCorner } from '@/lib/player/dock';
import { dismissPlayer, seekTo, setDockView, setFloatCorner, togglePlay, useDockView, usePlayerChapters, usePlayerState } from '@/lib/player/api';
import { usePlayerStore } from '@/lib/player/store';
import { useVideoStore } from '@/lib/youtube/store';
import { useSettingsStore } from '@/stores/settings';
import { useOpenFullSize } from './Band';
import { PlayButton, Scrubber, SkipButton, timeLeftText } from './parts';
import { backToVideo } from './usePlayerExtras';
import './player.css';

/** A press that moves less than this is a click (play or pause), not a drag. */
const DRAG_SLOP = 6;

function useFloatWidth(): number {
  const [width, setWidth] = useState(() => floatWidth(typeof window === 'undefined' ? 1280 : window.innerWidth));
  useEffect(() => {
    const onResize = () => setWidth(floatWidth(window.innerWidth));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return width;
}

export interface FloatFrameProps {
  title: string;
  /** What the window shows, for its label ("Video", "TV"). */
  what: string;
  playing: boolean;
  /** The slot attribute the window carries: VideoHost lies over `data-video-slot`, TvHost over `data-tv-slot`. */
  slot: 'data-video-slot' | 'data-tv-slot';
  /** A picture standing in until the player lies over the window. */
  thumb?: string | null;
  onToggle(): void;
  /** The switches at the top right, Close last. */
  ends: ReactNode;
  mid?: ReactNode;
  foot?: ReactNode;
  testId: string;
}

/**
 * The floating window itself, for a video or live TV: a 16:9 window in a corner (shared, remembered), dragged to the
 * nearest corner, a click plays or pauses, the controls on hover or while paused. Portalled to `body`, beside the
 * media layers: the app's frame is its own stacking context (isolation), so inside it the window would lie under
 * the picture and the picture would take every click.
 */
export function FloatFrame({ title, what, playing, slot, thumb, onToggle, ends, mid, foot, testId }: FloatFrameProps) {
  const corner = usePlayerStore((s) => s.floatCorner);
  const width = useFloatWidth();
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const press = useRef<{ x: number; y: number; moved: boolean; id: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // The media layers follow their slot on resize and scroll; a drag moves the window by transform, so they are told to look again.
  const follow = () => window.dispatchEvent(new Event('resize'));

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, [role="slider"], input')) return;
    press.current = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (!p.moved && Math.hypot(dx, dy) < DRAG_SLOP) return;
    p.moved = true;
    setDrag({ dx, dy });
    follow();
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (!p || p.id !== e.pointerId) return;
    if (!p.moved) {
      onToggle();
      return;
    }
    const box = rootRef.current?.getBoundingClientRect();
    if (box) setFloatCorner(nearestCorner(box.left + box.width / 2, box.top + box.height / 2, window.innerWidth, window.innerHeight));
    setDrag(null);
    requestAnimationFrame(follow);
  };

  return createPortal(
    <div
      ref={rootRef}
      className="lh-float"
      data-corner={corner}
      data-playing={playing}
      data-dragging={drag ? 'true' : undefined}
      style={{ width, transform: drag ? `translate(${drag.dx}px, ${drag.dy}px)` : undefined }}
      role="group"
      aria-label={`${what}: ${title}`}
      data-testid={testId}
      onTransitionEnd={follow}
    >
      <div className="lh-float-slot" {...{ [slot]: 'float' }}>
        {thumb ? <img className="lh-float-thumb" src={thumb} alt="" decoding="async" draggable={false} /> : null}
        <div className="lh-float-ui" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { press.current = null; setDrag(null); }}>
          <div className="lh-float-top">
            <span className="lh-float-title" title={title}>{title}</span>
            <span className="lh-float-ends">{ends}</span>
          </div>
          <div className="lh-float-mid">{mid}</div>
          <div className="lh-float-foot">{foot}</div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function FloatPlayer() {
  const player = usePlayerState();
  const chapters = usePlayerChapters();
  const view = useDockView();
  const eink = useSettingsStore((s) => s.einkMode);
  const target = useVideoStore((s) => s.target);
  const fullSize = useOpenFullSize(player.entry?.id, player.kind === 'video');

  if (!player.item || player.kind !== 'video' || view !== 'float' || fullSize || eink) return null;
  const { entry } = player;
  const title = entry?.title ?? player.item.title;
  const left = timeLeftText(player.position, player.duration, player.rate);
  return (
    <FloatFrame
      title={title}
      what="Video"
      playing={player.playing}
      slot="data-video-slot"
      // The video's picture stands in until the player is laid over the window (a video restored paused after a reload).
      thumb={target !== 'float' ? entry?.image_url : null}
      onToggle={togglePlay}
      testId="float-player"
      ends={
        <>
          <button type="button" className="lh-float-btn" onClick={() => backToVideo(entry)} aria-label="Back to the video's page" title="Back to the video" data-testid="float-to-page">
            <LineIcon name="theater" size={17} inherit />
          </button>
          <button type="button" className="lh-float-btn" onClick={() => setDockView('bar')} aria-label="Play in the bar" title="Play in the bar" data-testid="float-to-bar">
            <LineIcon name="dockbar" size={17} inherit />
          </button>
          <button type="button" className="lh-float-btn" onClick={() => setDockView('pill')} aria-label="Shrink to the corner" title="Shrink to the corner" data-testid="float-to-pill">
            <LineIcon name="dockpill" size={17} inherit />
          </button>
          <button type="button" className="lh-float-btn" onClick={dismissPlayer} aria-label={`Stop ${title} and close the player`} title="Stop and close" data-testid="float-close">
            <LineIcon name="close" size={16} inherit />
          </button>
        </>
      }
      mid={
        <>
          <SkipButton seconds={15} size={22} />
          <PlayButton playing={player.playing} size={46} icon={20} />
          <SkipButton seconds={30} size={22} />
        </>
      }
      foot={
        <>
          <Scrubber position={player.position} duration={player.duration} chapters={chapters} onSeek={seekTo} />
          <span className="lh-float-left">{left}</span>
        </>
      }
    />
  );
}
