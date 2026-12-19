/**
 * @file TickingCount.tsx
 * @description The docked bar's count, "N unread · date": the leading number ticks to its new value over about 400 ms when the same view's count changes (another view's number shows at once) in tabular Geist Mono. The parts drop from the right when the bar is narrow. Under e-ink and prefers-reduced-motion the number changes in place.
 * Used by: DockedBar.
 */
import { useEffect, useRef, useState } from 'react';

const TICK_MS = 400;
const LEADING_NUMBER = /^(\d[\d,]*)(.*)$/s;

function still(): boolean {
  if (typeof window === 'undefined') return true;
  return document.documentElement.classList.contains('theme-eink') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/** `view` names what the count belongs to (the folder, the feed): another view's number is shown at once, only the same view's count ticks. */
export function TickingCount({ text, view }: { text: string; view?: string }) {
  const match = LEADING_NUMBER.exec(text);
  const target = match ? Number(match[1].replace(/,/g, '')) : null;
  const [shown, setShown] = useState<number | null>(target);
  const from = useRef<number | null>(target);
  const seen = useRef(view);

  useEffect(() => {
    if (target === null) {
      from.current = null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the count ticks with requestAnimationFrame; a missing or still target, or another view's, is shown at once
      setShown(null);
      return;
    }
    const start = from.current;
    const moved = seen.current !== view;
    seen.current = view;
    if (start === null || start === target || moved || still()) {
      from.current = target;
      setShown(target);
      return;
    }
    const t0 = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / TICK_MS);
      const value = Math.round(start + (target - start) * (1 - (1 - p) ** 3));
      from.current = value;
      setShown(value);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a view change alone must not restart the tick
  }, [target]);

  // Each " · " part is its own element, so a narrow bar can drop the last parts whole (the date first) instead of cutting the name beside them (reader-bar.css).
  if (!match || shown === null) return <>{text.split(' · ').map((part, i) => <span key={i} className="lh-count-part">{part}</span>)}</>;
  const [first, ...rest] = match[2].split(' · ');
  return (
    <>
      <span className="lh-count-part">
        <span className="lh-tick-n">{shown.toLocaleString('en-GB')}</span>
        {first}
      </span>
      {rest.map((part, i) => (
        <span key={i} className="lh-count-part">{part}</span>
      ))}
    </>
  );
}
