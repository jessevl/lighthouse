/**
 * @file VideoHost.tsx
 * @description The one fixed layer that holds the YouTube iframe. The iframe never moves in the DOM, because moving it reloads it; this layer is positioned over whichever slot is visible: `[data-video-slot="stage"]` on the video page, `[data-video-slot="float"]` for the floating window (components/player/FloatPlayer), or `[data-video-slot="band"]` for the band's thumbnail. The stage wins while at least 30 % of it is on screen; scrolled away, the band takes the video like a mini player. It follows the slot with a ResizeObserver, a MutationObserver (slots come and go), and scroll and resize listeners.
 * Layering: the layer sits just above the stage (z-index 19) and under everything that floats: the floating pane (30), the phone header (30) and tab bar (40), menus (300), modals and sheets (260-270) and toasts (400). It is clipped to what its scrolling ancestors show, so it never covers the stage's bar or edges, and it hides (visibility only; the sound carries on) while something of the app covers its slot, such as the floating pane on a narrow stage.
 * A short note from a key ("Speed 1.5×", "Captions on", `sayOnVideo` in lib/youtube/store) shows at the top of the picture for a moment, as on TV.
 * Over the iframe a transparent layer catches clicks so YouTube's own overlays are never used: a click toggles play (a first tap on a touch screen shows the controls), a double click goes full screen. On the stage it also holds our controls (VideoControls), which fade in on pointer movement, focus and pause, and out after 2.5 s idle while playing; the sponsor-skip chip with Undo; the end card; and a plain error.
 * While the video is not over the band, the band's thumbnail slot gets the video's picture (`data-video-away` on the slot and `--wt-thumb` on the root, drawn by watch.css), so it is never an empty box.
 * YouTube's own controls: when `native` is set (More, Quality) the catch layer, our controls, the veil and the still are not drawn, so YouTube's bar works; a pill on the frame switches back.
 * Docked bar: while YouTube's own captions show (`captionState` 'youtube'), `data-docked` puts the iframe and its covers in the top of the layer and our bar in a strip of `--wt-strip` under them, always shown, so the bar never covers the captions (watch.css).
 * Contract: the layer carries `data-video-host`, `data-target` ("stage", "band" or "none"), `data-active` (controls shown) and `data-covered`; with no video loaded it is `hidden`. The engine (lib/youtube/engine) is attached and registered here, once, at the app root.
 * Used by: routes/__root.
 */
/* eslint-disable react-refresh/only-export-components -- the idle delay is exported beside the host so tests share one value */
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePhoneShell } from '@/components/shell/usePhoneShell';
import { toggleFullscreen } from '@/lib/youtube/fullscreen';
import { videoEngine } from '@/lib/youtube/engine';
import { readSlots, type ReadSlot } from '@/lib/media-slots';
import { clipInset, pickSlot, sameBox, type Box } from '@/lib/youtube/slots';
import { skipMessage } from '@/lib/youtube/sponsor';
import { useVideoStore } from '@/lib/youtube/store';
import { CaptionLayer } from './CaptionLayer';
import { EndCard } from './EndCard';
import { PromoCover, Veil } from './Fill';
import { VideoControls } from './VideoControls';
import './watch.css';

const CHIP_MS = 8000;
const NOTE_MS = 1800;
/** Idle time before the controls fade while the video plays. */
export const IDLE_MS = 2500;

/** True when something of the app (not a portal: menus, modals and toasts float above the layer anyway) lies over the visible part of the slot. */
function coveredInApp(slot: HTMLElement, host: HTMLElement, box: Box): boolean {
  if (box.width < 8 || box.height < 8 || typeof document.elementsFromPoint !== 'function') return false;
  const app = document.getElementById('root');
  const points: [number, number][] = [
    [0.5, 0.5],
    [0.12, 0.15],
    [0.88, 0.15],
    [0.12, 0.85],
    [0.88, 0.85],
  ];
  for (const [fx, fy] of points) {
    const x = box.left + box.width * fx;
    const y = box.top + box.height * fy;
    for (const el of document.elementsFromPoint(x, y)) {
      if (host.contains(el)) continue;
      if (el === slot || slot.contains(el) || el.contains(slot)) break; // the slot, or what it sits in: not covered here
      if (app && !app.contains(el)) break; // a portal (menu, modal, toast) floats above the layer anyway
      return true;
    }
  }
  return false;
}

const stageSlot = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-video-slot="stage"]');

export function VideoHost() {
  const rootRef = useRef<HTMLDivElement>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const entry = useVideoStore((s) => s.entry);
  const target = useVideoStore((s) => s.target);
  const listenOnly = useVideoStore((s) => s.listenOnly);
  const ended = useVideoStore((s) => s.ended);
  const error = useVideoStore((s) => s.error);
  const framed = useVideoStore((s) => s.framed);
  const settled = useVideoStore((s) => s.settled);
  const promoClear = useVideoStore((s) => s.promoClear);
  const captionState = useVideoStore((s) => s.captionState);
  const native = useVideoStore((s) => s.native);
  const stillSrc = entry?.image_url || (entry?.media_meta?.video_id ? `https://i.ytimg.com/vi/${entry.media_meta.video_id}/hqdefault.jpg` : '');
  const lastSkip = useVideoStore((s) => s.lastSkip);
  const playing = useVideoStore((s) => s.playing);
  const phone = usePhoneShell();
  const [chip, setChip] = useState(false);
  const [covered, setCovered] = useState(false);
  const [active, setActive] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const idle = useRef<number | null>(null);
  const loaded = !!entry;
  const onStage = target === 'stage';

  // The engine lives here: it creates the player inside the holder and registers with the façade.
  useEffect(() => {
    videoEngine.attach(holderRef.current);
    const off = videoEngine.register();
    return () => {
      off();
      videoEngine.attach(null);
    };
  }, []);

  useEffect(() => {
    const onChange = () => videoEngine.setFullscreen(!!document.fullscreenElement && document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Follow the visible slot.
  useEffect(() => {
    if (!loaded) {
      videoEngine.setTarget('none');
      return;
    }
    let raf = 0;
    let tracked: HTMLElement | null = null;
    let last: Box | null = null;
    let lastClip = '';
    let lastRadius = '';
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => schedule()) : null;

    function update() {
      raf = 0;
      const root = rootRef.current;
      if (!root) return;
      const slots = readSlots('data-video-slot');
      const pick = pickSlot(slots) as ReadSlot | null;
      // The band's picture stands in whenever the video is elsewhere.
      for (const s of slots) {
        if (s.name !== 'band' || !s.ref) continue;
        if (pick?.ref !== s.ref || useVideoStore.getState().listenOnly) s.ref.setAttribute('data-video-away', '');
        else s.ref.removeAttribute('data-video-away');
      }
      if (!pick || !pick.ref) {
        videoEngine.setTarget('none');
        if (tracked) ro?.unobserve(tracked);
        tracked = null;
        setCovered(false);
        return;
      }
      if (pick.ref !== tracked) {
        if (tracked) ro?.unobserve(tracked);
        tracked = pick.ref;
        ro?.observe(pick.ref);
      }
      const s = root.style;
      if (!sameBox(last, pick.rect)) {
        last = pick.rect;
        s.left = `${pick.rect.left}px`;
        s.top = `${pick.rect.top}px`;
        s.width = `${pick.rect.width}px`;
        s.height = `${pick.rect.height}px`;
      }
      const full = document.fullscreenElement === root;
      const clip = full ? '' : clipInset(pick.rect, pick.shownBox);
      if (clip !== lastClip) {
        lastClip = clip;
        s.clipPath = clip;
      }
      const radius = getComputedStyle(pick.ref).borderTopLeftRadius;
      if (radius !== lastRadius) {
        lastRadius = radius;
        s.setProperty('--wt-host-radius', radius);
      }
      setCovered(!full && coveredInApp(pick.ref, root, pick.shownBox));
      videoEngine.setTarget(pick.name);
    }
    function schedule() {
      if (!raf) raf = requestAnimationFrame(update);
    }

    update();
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-video-slot', 'class', 'hidden', 'data-phone', 'data-shown', 'data-layout'] });
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('transitionend', schedule, true);
    window.addEventListener('animationend', schedule, true);
    const poll = window.setInterval(schedule, 600);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      mo.disconnect();
      ro?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('transitionend', schedule, true);
      window.removeEventListener('animationend', schedule, true);
      window.clearInterval(poll);
      document.querySelectorAll('[data-video-slot="band"][data-video-away]').forEach((el) => el.removeAttribute('data-video-away'));
    };
  }, [loaded]);

  // The band's stand-in picture.
  useEffect(() => {
    const url = entry?.image_url;
    document.documentElement.style.setProperty('--wt-thumb', url ? `url("${url.replace(/["\\\n]/g, '')}")` : 'none');
    return () => {
      document.documentElement.style.removeProperty('--wt-thumb');
    };
  }, [entry?.image_url]);

  // A note from a key shows for a moment.
  useEffect(() => {
    let timer = 0;
    const unsubscribe = useVideoStore.subscribe((s, prev) => {
      if (!s.note || s.note === prev.note) return;
      setNote(s.note.text);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setNote(null), NOTE_MS);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, []);

  // The sponsor chip stays a few seconds.
  useEffect(() => {
    if (!lastSkip) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the chip is a timed state: shown for CHIP_MS after a skip, hidden at once without one
      setChip(false);
      return;
    }
    setChip(true);
    const id = window.setTimeout(() => setChip(false), CHIP_MS);
    return () => window.clearTimeout(id);
  }, [lastSkip]);

  // The controls: shown while paused or a menu is open; otherwise they fade after a while without movement (keyboard focus inside keeps them).
  const wake = useCallback(() => {
    setActive(true);
    if (idle.current) window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => {
      idle.current = null;
      const root = rootRef.current;
      const focused = document.activeElement as HTMLElement | null;
      const focusInside = !!root && !!focused && root.contains(focused) && focused.matches(':focus-visible');
      if (useVideoStore.getState().playing && !focusInside) setActive(false);
    }, IDLE_MS);
  }, []);
  useEffect(() => {
    if (!playing || menuOpen) {
      if (idle.current) window.clearTimeout(idle.current);
      idle.current = null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- controls stay shown while paused or a menu is open; the idle timer owns the rest
      setActive(true);
    } else wake();
  }, [playing, menuOpen, wake]);
  useEffect(
    () => () => {
      if (idle.current) window.clearTimeout(idle.current);
    },
    [],
  );
  // Keys on the page (seek, speed) count as activity too, so the controls show what changed.
  useEffect(() => {
    if (!onStage) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey && !e.ctrlKey && !e.altKey && stageSlot()) wake();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStage, wake]);

  const onCatch = (e: React.MouseEvent) => {
    // A first tap on a touch screen shows the controls; the next one plays or pauses.
    if ((e.nativeEvent as PointerEvent).pointerType === 'touch' && !active) {
      wake();
      return;
    }
    videoEngine.toggle();
    wake();
  };

  const controls = onStage && !error && !ended && !native;
  // YouTube draws its captions at the foot of the iframe and the IFrame API cannot move them, so while they are on, our bar sits in a strip under the iframe's box (the slot grows by the strip, VideoPage) and never over them.
  const docked = onStage && !native && captionState === 'youtube';
  return (
    <div
      ref={rootRef}
      className="wt-host"
      data-video-host
      data-target={loaded ? target : 'none'}
      data-listen-only={listenOnly || undefined}
      data-covered={covered || undefined}
      data-docked={docked || undefined}
      data-active={controls && active ? 'true' : 'false'}
      aria-hidden={loaded && onStage && !listenOnly && !covered ? undefined : true}
      hidden={!loaded}
      onPointerMove={controls ? wake : undefined}
      onPointerDown={controls ? wake : undefined}
      onFocus={controls ? wake : undefined}
    >
      <div ref={holderRef} className="wt-holder" />
      {native ? null : <Veil shown={!settled || !playing} bottom={!playing || !settled} stillSrc={stillSrc} />}
      {native ? null : <PromoCover shown={!promoClear} stillSrc={stillSrc} />}
      {stillSrc && !native ? <img className="wt-still" data-shown={!framed || undefined} data-hold={((phone || target !== 'stage') && !settled) || undefined} src={stillSrc} alt="" decoding="async" draggable={false} aria-hidden="true" /> : null}
      {native ? null : <div className="wt-catch" role="button" tabIndex={-1} aria-label="Play or pause" onClick={onCatch} onDoubleClick={() => toggleFullscreen()} />}
      {native && onStage ? (
        <button type="button" className="wt-native-pill" data-testid="native-back" onClick={() => videoEngine.setNative(false)}>
          Back to Lighthouse controls
        </button>
      ) : null}
      {native ? null : <CaptionLayer active={controls && active} />}
      {controls ? <VideoControls phone={phone} onMenu={setMenuOpen} /> : null}
      {onStage && note ? (
        <span className="wt-vc-note" role="status" data-testid="video-note">
          {note}
        </span>
      ) : null}
      {onStage && chip && lastSkip ? (
        <span className="wt-chip" role="status">
          {skipMessage(lastSkip.seconds)}
          <button type="button" onClick={() => videoEngine.undoSkip(lastSkip)}>
            Undo
          </button>
        </span>
      ) : null}
      {error && onStage ? (
        <div className="wt-error" role="alert">
          <span>{error}</span>
          {entry?.url ? (
            <a href={entry.url} target="_blank" rel="noopener noreferrer">
              Open on YouTube ↗
            </a>
          ) : null}
        </div>
      ) : null}
      {ended && onStage && !error ? <EndCard /> : null}
    </div>
  );
}
