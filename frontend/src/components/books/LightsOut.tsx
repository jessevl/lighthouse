/**
 * @file LightsOut.tsx
 * @description Lights out over an open book. From the set time (Settings, Books) until 05:00 the whole screen goes to night: a vignette of a chair, a lamp and the open book under a window of stars fills the left two thirds, and the words (it is this late, how long you read today, ten more minutes, close the book) fill the last third; on a phone the picture sits above the words. The picture is always night, so the overlay is a `.dark` wrapper (every theme but e-ink). "Close the book" puts the lamp out over 1.6 s, says "Goodnight." and then closes; under reduced motion or e-ink the lamp is out at once and the goodnight stays a moment. Escape is the same as "Ten more minutes". Tab stays inside the dialog. Nothing shows when no time is set.
 *
 * Used by: components/books/EPUBReader.
 */
/* eslint-disable react-refresh/only-export-components -- lights out exports its context and hook beside the overlay; hot reload falls back to a full reload */
import { useEffect, useRef, useState, useLayoutEffect } from 'react';
import { LightsOutPicture } from '@/components/pictures/LazyPictures';
import { LineIcon } from '@/icons/LineIcon';
import { useSettingsStore } from '@/stores/settings';
import { isLightsOut } from '@/lib/lights-out';
import { dayKeyBack, formatActive, loadWeek } from '@/lib/reading-week';
import './lightsout.css';

const SNOOZE_MS = 10 * 60_000;
/** How long the lamp takes to go out, and how long the goodnight stays when the lamp goes out at once. */
export const LAMP_OUT_MS = 1600;
export const GOODNIGHT_STILL_MS = 700;

export function formatClock(now: Date): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

const reducedMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function LightsOut({ onClose }: { onClose: () => void }) {
  const lightsOutTime = useSettingsStore((s) => s.lightsOutTime);
  const eink = useSettingsStore((s) => s.einkMode);
  const [now, setNow] = useState(() => new Date());
  const [snoozedUntil, setSnoozedUntil] = useState(0);
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  useLayoutEffect(() => { closeRef.current = onClose; });

  useEffect(() => {
    if (!lightsOutTime) return;
    // A tick right away, from a timer callback, so a changed time is checked at once.
    const first = window.setTimeout(() => setNow(new Date()), 0);
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [lightsOutTime]);

  const shown = Boolean(lightsOutTime) && isLightsOut(now, lightsOutTime) && now.getTime() >= snoozedUntil;
  const closing = closedAt !== null;

  // Closing: the lamp goes out, then the book closes.
  useEffect(() => {
    if (closedAt === null) return;
    const timer = window.setTimeout(() => closeRef.current(), eink || reducedMotion() ? GOODNIGHT_STILL_MS : LAMP_OUT_MS);
    return () => window.clearTimeout(timer);
  }, [closedAt, eink]);

  // Focus moves into the dialog; Escape is "Ten more minutes"; Tab stays between its buttons.
  useEffect(() => {
    if (!shown) return;
    const el = root.current;
    el?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (closedAt === null) setSnoozedUntil(Date.now() + SNOOZE_MS);
        return;
      }
      if (e.key !== 'Tab' || !el) return;
      const buttons = [...el.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (!el.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [shown, closedAt]);

  if (!shown) return null;

  const ms = loadWeek(now)[dayKeyBack(now, 0)]?.ms ?? 0;
  const minutes = Math.floor(ms / 60_000);

  return (
    <div ref={root} className={`lh-lightsout${eink ? '' : ' dark'}`} role="dialog" aria-modal="true" aria-labelledby="lh-lightsout-title" data-testid="lights-out" data-closing={closing || undefined}>
      <div className="lh-lightsout-pic">
        <LightsOutPicture closedAt={closedAt} />
      </div>
      <div className="lh-lightsout-words">
        <LineIcon name="sleep" size={28} />
        <h2 id="lh-lightsout-title">{closing ? 'Goodnight.' : `It's ${formatClock(now)}. Lights out.`}</h2>
        {!closing && minutes > 0 && <p>{`You read ${formatActive(ms)} today`}</p>}
        <div className="lh-lightsout-actions">
          <button type="button" className="lh-lightsout-btn" disabled={closing} onClick={() => setSnoozedUntil(Date.now() + SNOOZE_MS)}>
            Ten more minutes
          </button>
          <button type="button" className="lh-lightsout-btn lh-lightsout-primary" disabled={closing} onClick={() => setClosedAt(performance.now())}>
            Close the book
          </button>
        </div>
      </div>
    </div>
  );
}
