/**
 * PullToRefreshIndicator Component
 * Displays a visual indicator during pull-to-refresh gesture.
 * Shows the Lighthouse mark: while you pull, its lamp swells with the pull; on release it flashes once, then the light breathes while the refresh runs.
 */

import { useEffect, useRef, useState } from 'react';
import { LighthouseMark } from '@/components/brand/LighthouseMark';
import { cn } from '@/lib/utils';

/** How long the cone's sweep after a release lasts. mark.css uses the same 900 ms. */
const SWEEP_MS = 900;

interface PullToRefreshIndicatorProps {
  pullDistance: number;
  isRefreshing: boolean;
  isPulling: boolean;
  progress: number;
}

export function PullToRefreshIndicator({
  pullDistance,
  isRefreshing,
  isPulling,
  progress,
}: PullToRefreshIndicatorProps) {
  // On release the cone sweeps once, then the beam syncs while the refresh runs.
  const [released, setReleased] = useState(false);
  const wasPulling = useRef(false);
  useEffect(() => {
    const justReleased = wasPulling.current && !isPulling;
    wasPulling.current = isPulling;
    if (!justReleased) return;
    setReleased(true);
    const t = window.setTimeout(() => setReleased(false), SWEEP_MS);
    return () => window.clearTimeout(t);
  }, [isPulling]);

  if (!isPulling && !isRefreshing) return null;

  const scale = Math.min(1, 0.5 + progress * 0.5);
  const opacity = Math.min(1, progress * 1.5);

  return (
    <div
      className="absolute left-0 right-0 z-30 flex items-center justify-center pointer-events-none"
      style={{
        top: 48, // Below the floating header
        height: pullDistance,
        transition: isPulling ? 'none' : 'height 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      <div
        className={cn(
          'w-11 h-11 rounded-full flex items-center justify-center',
          'bg-[var(--color-surface-base)] shadow-lg border border-[var(--color-border-subtle)]',
          isRefreshing && 'animate-bounce-in'
        )}
        style={{
          opacity,
          transform: `scale(${scale})`,
          transition: isPulling ? 'none' : 'all 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        <LighthouseMark size={28} pull={isPulling ? progress : undefined} state={isPulling ? 'idle' : released ? 'sweep' : isRefreshing ? 'syncing' : 'idle'} />
      </div>
    </div>
  );
}
