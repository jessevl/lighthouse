/**
 * @file PhoneCapsule.tsx
 * @description The phone's now-playing capsule, floating above the tab bar. Renders null until something has played (Up next waiting does not bring it). Tap it or swipe it up for the Now playing sheet; swipe it sideways to skip (left for the next item, right for the one before); while paused, swipe it down or tap its × to stop and put it away until the next play. A thin line along the bottom shows how far in.
 * Contract: `<div data-capsule data-kind data-playing>` inside PhoneShell's `[data-capsule-slot]`.
 * Used by: PhoneShell.
 */
import { useRef } from 'react';
import { formatClock } from '@/lib/listen-passages';
import { LineIcon } from '@/icons/LineIcon';
import { dismissPlayer, next, previous, usePlayerState } from '@/lib/player/api';
import { setSheetOpen } from '@/lib/player/store';
import { useSettingsStore } from '@/stores/settings';
import { useOpenFullSize } from './Band';
import { Art, metaLine, PlayButton } from './parts';
import { usePlayerExtras } from './usePlayerExtras';
import './player.css';

const SWIPE = 36;

export function PhoneCapsule() {
  const player = usePlayerState();
  const reads = player.kind === 'story';
  const extras = usePlayerExtras(reads);
  const eink = useSettingsStore((s) => s.einkMode);
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const fullSize = useOpenFullSize(player.entry?.id, player.kind === 'video');
  if (!player.item || fullSize) return null;

  const shown = player.entry;
  const title = shown?.title ?? player.item.title;
  const fraction = player.duration > 0 ? Math.min(1, player.position / player.duration) : 0;
  // A phone's line is short: the chapter (or the show) and the time left.
  const meta = metaLine(player, extras)
    .split(' · ')
    .filter((part) => part !== (shown?.feed?.title ?? ''))
    .join(' · ') || shown?.feed?.title || formatClock(player.position);

  return (
    <div
      className="lh-pcap"
      data-capsule
      data-kind={player.kind ?? undefined}
      data-playing={player.playing}
      data-testid="phone-capsule"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('.lh-pbtn')) return;
        start.current = { x: e.clientX, y: e.clientY };
        swiped.current = false;
      }}
      onPointerUp={(e) => {
        const from = start.current;
        start.current = null;
        if (!from) return;
        const dx = e.clientX - from.x;
        const dy = e.clientY - from.y;
        if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) {
          swiped.current = true;
          if (dx < 0) next();
          else previous();
        } else if (dy < -SWIPE) {
          swiped.current = true;
          setSheetOpen(true);
        } else if (dy > SWIPE && !player.playing) {
          swiped.current = true;
          dismissPlayer();
        }
      }}
      onPointerCancel={() => {
        start.current = null;
      }}
    >
      {eink ? null : <Art entry={shown} kind={player.kind} size={40} />}
      <button
        type="button"
        className="lh-band-open"
        aria-label={`Open ${title}`}
        data-testid="capsule-open"
        onClick={() => {
          if (swiped.current) {
            swiped.current = false;
            return;
          }
          setSheetOpen(true);
        }}
      >
        <span className="lh-band-title" data-serif={reads ? 'true' : undefined}>{title}</span>
        <span className="lh-band-meta">{meta}</span>
      </button>
      <PlayButton playing={player.playing} size={34} icon={14} />
      {player.playing ? null : (
        <button type="button" className="lh-pbtn lh-pcap-close" onClick={dismissPlayer} aria-label="Stop and close the player" title="Close" data-words="Close" data-testid="capsule-close">
          <LineIcon name="close" size={15} inherit />
        </button>
      )}
      <span className="lh-pcap-line" aria-hidden="true">
        <i style={{ width: `${fraction * 100}%` }} />
      </span>
    </div>
  );
}
