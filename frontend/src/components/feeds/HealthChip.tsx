/**
 * @file HealthChip.tsx
 * @description The health chip of a feed row (Fine, Slow, Quiet, Failing, Paused), in the colour that says it. Split from FeedsView to keep that file under the size limit.
 * Used by: FeedsView.
 */
import { hueVar } from '@frameer/lib/hues';
import type { FeedHealthState } from '@/lib/feed-health';

const CHIP_HUE: Record<FeedHealthState, 'green' | 'orange' | 'yellow' | 'red' | 'gray'> = {
  fine: 'green',
  slow: 'orange',
  quiet: 'yellow',
  failing: 'red',
  paused: 'gray',
};

export function HealthChip({ state, label }: { state: FeedHealthState; label: string }) {
  const hue = CHIP_HUE[state];
  return (
    <span className="lh-hc" data-health={state} style={{ background: hueVar(hue, 'fill'), color: hueVar(hue, 'ink') }}>
      {label}
    </span>
  );
}
