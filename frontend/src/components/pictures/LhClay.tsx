/**
 * @file LhClay.tsx
 * @description Lighthouse's clay canvas: Frameer's ClayCanvas with the app's rules added. Under e-ink the picture is one still frame in grey (the draw gets t 0, reduced and eink; no loop, no lean, no squash, no visitors). Elsewhere a picture that moves on its own (`live`) plays for 14 s after it mounts, after its data changes, or after the pointer or focus comes back, and then rests on its finished frame (the same rest as the empty states had). Every frame also carries the part of the day and the season.
 * Pictures are decoration: the canvas is hidden from assistive technology and what it shows is said in text beside it.
 *
 * Used by: Pictures and every picture in it.
 */
/* eslint-disable react-refresh/only-export-components -- the rest delay is exported beside the component so tests share one value */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ClayCanvas, type ClayDraw } from '@frameer/clay/ClayCanvas';
import { phaseOf } from '@frameer/clay/clay';
import { currentSeason } from '@/lib/pictures/season';
import { twoInks } from '@/lib/pictures/twoInks';
import { useSettingsStore } from '@/stores/settings';
import type { LhDraw, LhFrame } from './frame';
import './pictures.css';

/** How long idle movement plays before the picture rests (the empty states' own rule). */
export const REST_AFTER_MS = 14000;

/**
 * A picture is decoration, and drawing one costs 5 to 20 ms (measuring the box forces a layout, then the scene is painted). A
 * view that opens with several would spend them all in the frame of the press, so each canvas waits until the view's content has been
 * painted and then takes its own animation frame, one per frame, in the order they asked. The box is there from the start; the picture
 * fades in (--lh-fade, none under e-ink and reduced motion). A picture below the fold is not drawn at all until it is within a screen
 * of the view (a folder of 40 stories draws the ten it shows, so the list is done in the frames of the press, not 40 frames later).
 */
const waiting: Array<() => void> = [];
let pumping = false;
function pump(): void {
  const next = waiting.shift();
  if (!next) {
    pumping = false;
    return;
  }
  next();
  requestAnimationFrame(pump);
}
function afterPaint(go: () => void): () => void {
  waiting.push(go);
  if (!pumping) {
    pumping = true;
    // The first frame carries the content; the pictures start in the frame after it.
    requestAnimationFrame(() => setTimeout(pump, 0));
  }
  return () => {
    const i = waiting.indexOf(go);
    if (i >= 0) waiting.splice(i, 1);
  };
}

/** E-ink: the finished frame is reduced to the two inks (see lib/pictures/twoInks); the outline is 1.5 CSS px. */
function inkTwice(ctx: CanvasRenderingContext2D): void {
  const { width, height } = ctx.canvas ?? { width: 0, height: 0 };
  if (width === 0 || height === 0) return;
  try {
    const shot = ctx.getImageData(0, 0, width, height);
    twoInks(shot.data, width, height, Math.max(1, Math.round(1.5 * (window.devicePixelRatio || 1))));
    ctx.putImageData(shot, 0, 0);
  } catch {
    // A canvas that cannot be read keeps the grayscale filter of pictures.css.
  }
}

interface LhClayProps {
  draw: LhDraw;
  /** The picture moves on its own while awake (a flame, steam, a needle). Events (the draw returning true) need no `live`. */
  live?: boolean;
  /** Keeps a live picture awake whatever the clock says (media is playing, the lamp is lit by hand). */
  active?: boolean;
  /** Leans toward the pointer and squashes when pressed; off for scenes that fill a place. */
  alive?: boolean;
  /** Repaints when this changes (the data the picture shows), and wakes it. */
  version?: unknown;
  /** Wakes the picture when this changes (the place around it was hovered or focused). */
  wake?: number;
  className?: string;
}

export function LhClay({ draw, live = false, active = false, alive = true, version, wake, className }: LhClayProps) {
  const eink = useSettingsStore((s) => s.einkMode);
  const [awake, setAwake] = useState(true);
  const [nudges, setNudges] = useState(0);
  const [drawn, setDrawn] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = box.current;
    if (typeof IntersectionObserver === 'undefined' || !el) return afterPaint(() => setDrawn(true));
    let cancel: (() => void) | null = null;
    const near = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || cancel) return;
        near.disconnect();
        cancel = afterPaint(() => setDrawn(true));
      },
      { rootMargin: '400px 0px' },
    );
    near.observe(el);
    return () => {
      near.disconnect();
      cancel?.();
    };
  }, []);

  // Awake on mount, on new data, on a wake from outside and when the pointer or focus arrives; asleep again after the rest.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- wakes the picture and starts its rest timer in one effect, so the timer and the flag cannot drift apart
    setAwake(true);
    const timer = setTimeout(() => setAwake(false), REST_AFTER_MS);
    return () => clearTimeout(timer);
  }, [version, wake, nudges]);
  const nudge = useCallback(() => setNudges((n) => n + 1), []);

  const running = !eink && live && (awake || active);
  // A resting live picture shows its finished frame; one that is not live keeps real time for its events.
  const still = eink || (live && !running);

  const framed = useCallback<ClayDraw>(
    (ctx, f) => {
      const now = new Date();
      // E-ink has no sun: shadows are plain contact shadows, so nothing is cast to one side.
      const base = still ? { ...f, t: 0, reduced: true } : f;
      const pal = eink ? { ...base.pal, sun: undefined } : base.pal;
      const frame: LhFrame = { ...base, pal, eink, phase: phaseOf(now.getHours() + now.getMinutes() / 60), season: currentSeason(now) };
      const result = draw(ctx, frame);
      if (eink) inkTwice(ctx);
      return result;
    },
    [draw, eink, still],
  );

  return (
    <span ref={box} className={drawn ? 'lh-clay lh-fade-in' : 'lh-clay'} onPointerEnter={nudge} onFocus={nudge}>
      {drawn ? <ClayCanvas draw={framed} live={running} alive={alive && !eink} version={version} className={className} /> : null}
    </span>
  );
}
