/**
 * @file useClock.ts
 * @description The time now, ticking every `everyMs` while the component shows, so the guide's "on now", progress,
 * time left and "ends at" move on by themselves.
 * Used by: components/tv (TvView, TvOverlay, TvFloat), components/watch (VideoPage, VideoControls).
 */
import { useEffect, useState } from 'react';

export function useClock(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(id);
  }, [everyMs]);
  return now;
}
