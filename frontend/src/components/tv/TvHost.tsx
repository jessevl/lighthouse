/**
 * @file TvHost.tsx
 * @description The one fixed layer that holds live TV's `<video>` (lib/tv/engine), as VideoHost holds the YouTube
 * player: the element never moves in the DOM, and the layer lies over whichever `[data-tv-slot]` shows, the TV page's
 * screen (`stage`) or the floating window (`float`, TvFloat), clipped to what their scrollers show. With no slot on
 * screen the layer hides and the sound carries on until the channel is stopped. Over the picture on the page (and in
 * full screen) lie its controls (TvOverlay), shown while the pointer moves and for a moment after. With a mouse a
 * click on the picture plays or pauses and a double click goes full screen; on a touch screen a tap shows or hides
 * the controls and a sideways swipe changes channel (left for the next). In full screen away from the TV page the
 * layer takes the TV's keys itself (useTvKeys), and the pointer hides with the controls.
 * Layering: z-index 19, like VideoHost (only one of them ever has something to show).
 * Used by: routes/__root.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePhoneShell } from '@/components/shell/usePhoneShell';
import { readSlots } from '@/lib/media-slots';
import { tvEngine, useTvStore } from '@/lib/tv/engine';
import { clipInset, pickSlot, sameBox, type Box } from '@/lib/youtube/slots';
import { floatTv } from './open-tv';
import { TvOverlay } from './TvOverlay';
import { useTvKeys } from './useTvKeys';
import './tv.css';

const IDLE_MS = 2600;
const SWIPE_PX = 60;

export function TvHost() {
  const rootRef = useRef<HTMLDivElement>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const tuned = useTvStore((s) => s.channel != null);
  const target = useTvStore((s) => s.target);
  const fullscreen = useTvStore((s) => s.fullscreen);
  const onPage = useTvStore((s) => s.onPage);
  const phone = usePhoneShell();
  const [active, setActive] = useState(false);
  const idle = useRef(0);
  const down = useRef<{ x: number; y: number; type: string } | null>(null);
  const lastType = useRef('mouse');

  /** Shows the controls, and hides them again after a moment without a move. */
  const poke = useCallback(() => {
    setActive(true);
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => setActive(false), IDLE_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(idle.current), []);

  useTvKeys(fullscreen && !onPage, { onKey: poke });

  // The host is mounted only while Live broadcasts is on (LazyTv): switched off, the channel stops with it.
  useEffect(() => {
    const el = tvEngine.element();
    holderRef.current?.appendChild(el);
    return () => tvEngine.stop();
  }, []);

  // Follow the visible slot.
  useEffect(() => {
    if (!tuned) {
      tvEngine.setTarget('none');
      return;
    }
    let raf = 0;
    let last: Box | null = null;
    let lastClip = '';
    function update() {
      raf = 0;
      const root = rootRef.current;
      if (!root) return;
      const pick = pickSlot(readSlots('data-tv-slot'));
      if (!pick || !pick.ref) {
        tvEngine.setTarget('none');
        return;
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
      const read = readSlots('data-tv-slot').find((r) => r.ref === pick.ref);
      const clip = full || !read ? '' : clipInset(pick.rect, read.shownBox);
      if (clip !== lastClip) {
        lastClip = clip;
        s.clipPath = clip;
      }
      s.setProperty('--tv-host-radius', getComputedStyle(pick.ref).borderTopLeftRadius);
      tvEngine.setTarget(pick.name === 'float' ? 'float' : 'stage');
    }
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-tv-slot', 'class', 'hidden', 'data-corner'] });
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('transitionend', schedule, true);
    const poll = window.setInterval(schedule, 600);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      mo.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('transitionend', schedule, true);
      window.clearInterval(poll);
    };
  }, [tuned]);

  const overlay = tuned && (target === 'stage' || fullscreen);
  return (
    <div ref={rootRef} className="tv-host" data-tv-host data-target={tuned ? target : 'none'} data-idle={overlay && !active ? true : undefined} aria-hidden={target === 'none' ? true : undefined} onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(false)}>
      <div ref={holderRef} className="tv-holder" />
      <div
        className="tv-catch"
        role="button"
        tabIndex={-1}
        aria-label="Play or pause"
        onPointerDown={(e) => {
          lastType.current = e.pointerType;
          down.current = { x: e.clientX, y: e.clientY, type: e.pointerType };
        }}
        onPointerUp={(e) => {
          const d = down.current;
          down.current = null;
          if (!d || d.type !== 'touch') return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) {
            tvEngine.zap(dx < 0 ? 1 : -1);
            poke();
          } else if (active) {
            window.clearTimeout(idle.current);
            setActive(false);
          } else poke();
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse') poke();
        }}
        onClick={() => {
          if (lastType.current === 'touch') return;
          tvEngine.toggle();
          poke();
        }}
        onDoubleClick={() => tvEngine.toggleFullscreen()}
      />
      {overlay ? (
        <div className="tv-osd-holder" onPointerMove={(e) => e.pointerType === 'mouse' && poke()} onFocus={poke}>
          <TvOverlay shown={active} phone={phone} onFloat={phone ? undefined : floatTv} />
        </div>
      ) : null}
    </div>
  );
}
