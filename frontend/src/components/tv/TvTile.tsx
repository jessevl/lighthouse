/**
 * @file TvTile.tsx
 * @description One channel as a tile, on the guide page's shelves and in the player page's row of what else is on:
 * the logo on its plate with the channel's number, a star for a favourite and how far in the programme on now is, then
 * the name and what is on (or Live and the picture's quality). The channel on screen is marked in coral; one that
 * did not play in this browser just now is dimmed and says so.
 * Used by: components/tv (TvGuideView, TvView).
 */
import { LineIcon } from '@/icons/LineIcon';
import { clockOf, nowNext, progressOf, spanOf } from '@/lib/tv/guide';
import type { TvChannel, TvProgramme } from '@/types/api';
import { TvLogo } from './TvLogo';

export function TvTile({ channel, number, current, favourite, unplayable, onTune, now, programmes }: { channel: TvChannel; number?: number; current: boolean; favourite: boolean; unplayable: boolean; onTune(c: TvChannel): void; now: number; programmes?: TvProgramme[] }) {
  const { now: on, next } = nowNext(programmes, now);
  const title = [channel.name, on ? `On now: ${on.title}, ${spanOf(on)}` : '', next ? `Next: ${next.title}, ${clockOf(next.start)}` : ''].filter(Boolean).join('\n');
  return (
    <button type="button" className="tv-tile" data-current={current || undefined} data-unplayable={(unplayable && !current) || undefined} onClick={() => onTune(channel)} aria-pressed={current} data-testid="tv-tile" title={title}>
      <span className="tv-tile-plate">
        <TvLogo channel={channel} />
        {number ? <span className="tv-num tv-tile-num">{number}</span> : null}
        {favourite ? (
          <span className="tv-tile-star" aria-label="Favourite">
            <LineIcon name="star" size={13} inherit />
          </span>
        ) : null}
        {on ? (
          <span className="tv-tile-progress" aria-hidden="true">
            <b style={{ width: `${progressOf(on, now) * 100}%` }} />
          </span>
        ) : null}
      </span>
      <span className="tv-tile-name">{channel.name}</span>
      <span className="tv-tile-sub">{unplayable && !current ? 'Did not play just now' : on ? on.title : channel.quality ? `Live · ${channel.quality}` : 'Live'}</span>
    </button>
  );
}
