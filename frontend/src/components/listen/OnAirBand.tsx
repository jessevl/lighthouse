/**
 * @file OnAirBand.tsx
 * @description The hero of Up next (shell/QueueHero, shared with Watch later): what is on air (the loaded episode,
 * else the next one in line) with its show's artwork and a glow of its colours, the show, how long ago it came, its
 * progress and time left, Play (Pause, Resume) and Now playing while one is loaded, and a summary line (how many
 * follow, when the list ends, how many wait in New, which opens New); the radio desk's clay picture stands at the
 * right. The picture is decoration: the Play button does what a press on the radio does, so nothing is lost without
 * a pointer.
 *
 * Used by: UpNext.
 */
import { artUrl } from '@/lib/art';
import { useMemo } from 'react';
import { RadioDeskPicture } from '@/components/pictures/LazyPictures';
import { QueueHero } from '@/components/shell/QueueHero';
import { openNowPlaying, playQueueItem, togglePlay } from '@/lib/player/api';
import { radioDeskModel, radioPress } from '@/lib/pictures/radioDesk';
import type { PlayerState } from '@/lib/player/types';
import { defaultHue, useHuesStore } from '@/stores/hues';
import type { QueueItem } from '@/types/api';
import { timeLeftLabel, whenLabel, type OnAir } from './model';
import { ShowArt } from './ShowArt';

interface OnAirBandProps {
  onAir: OnAir | null;
  player: PlayerState;
  items: readonly QueueItem[];
  /** Entry ids saved on this device. */
  downloaded: ReadonlySet<string>;
  newCount: number;
  /** Total listening time of Up next, in seconds, and when it ends ("21:40"). */
  total: number;
  endsAt: string;
  downloadedCount: number;
  episodeCount: number;
  now: number;
  phone: boolean;
  onOpenNew: () => void;
  onOpenDownloaded: () => void;
}

const count = (n: number) => n.toLocaleString('en-GB');

export function OnAirBand({ onAir, player, items, downloaded, newCount, total, endsAt, downloadedCount, episodeCount, now, phone, onOpenNew, onOpenDownloaded }: OnAirBandProps) {
  const feedHues = useHuesStore((s) => s.feedHues);
  const percentPlayed = Math.round((player.duration > 0 ? player.position / player.duration : 0) * 100);
  const model = useMemo(
    () => radioDeskModel({ player, upNext: items, downloaded, newCount, hueOf: (id) => feedHues[id] ?? defaultHue(id) }),
    // The player's position changes every second; the model rounds it to a percent, so only that gate matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `player` is read whole but only its kind, playing flag and percent can change the model
    [player.kind, player.playing, percentPlayed, items, downloaded, newCount, feedHues],
  );
  const press = () => {
    const what = radioPress(player.kind === 'episode' && !!player.item, items);
    if (what?.do === 'toggle') togglePlay();
    else if (what?.do === 'play') playQueueItem(what.itemId);
  };
  const entry = onAir?.entry;
  const show = entry?.feed?.title;
  const kicker = !onAir ? 'Up next' : onAir.playing ? 'On air' : onAir.loaded ? 'Paused' : 'Next up';
  const when = entry ? whenLabel(Date.parse(entry.published_at) || 0, now) : '';
  const left = onAir && onAir.left > 0 ? timeLeftLabel(onAir.left, onAir.loaded || onAir.fraction > 0) : '';
  const pct = Math.round((onAir?.fraction ?? 0) * 100);
  const canPlay = onAir ? onAir.loaded || onAir.itemId != null : false;

  const after = Math.max(0, items.length - (onAir?.itemId != null && items.some((i) => i.id === onAir.itemId) ? 1 : 0));
  const summary =
    items.length > 0 || newCount > 0 ? (
      <>
        {after > 0 ? `Then ${count(after)} more` : items.length ? 'The last one' : ''}
        {items.length > 0 && total > 0 ? ` · ends around ${endsAt}` : ''}
        {episodeCount > 0 ? (
          <>
            {' · '}
            <button type="button" onClick={onOpenDownloaded}>
              {downloadedCount} of {episodeCount} downloaded
            </button>
          </>
        ) : null}
        {newCount > 0 ? (
          <>
            {' · '}
            <button type="button" onClick={onOpenNew}>
              {count(newCount)} new
            </button>
          </>
        ) : null}
      </>
    ) : null;

  return (
    <QueueHero
      testId="onair-band"
      ariaLabel={onAir && entry ? 'On air' : 'Up next'}
      phone={phone}
      desk={<RadioDeskPicture model={model} onPress={press} />}
      deskTestId="radio-desk"
      art={onAir && entry ? { node: <ShowArt feed={entry.feed} size={196} radius={0} />, shape: 'square', onPress: onAir.loaded ? togglePlay : press } : null}
      glow={(entry?.feed?.artwork_url && artUrl('feed', entry.feed.id, 64)) || entry?.feed?.artwork_url}
      kicker={onAir && entry ? [kicker, show].filter(Boolean).join(' · ') : 'Up next'}
      title={onAir && entry ? entry.title : 'Only stories to read aloud'}
      fraction={onAir && entry && (pct > 0 || onAir.loaded) ? pct / 100 : null}
      detail={onAir && entry ? [when, left].filter(Boolean).join(' · ') : 'The radio waits for an episode.'}
      playing={!!onAir?.playing}
      primary={onAir && entry ? { label: onAir.playing ? 'Pause' : onAir.loaded ? 'Resume' : 'Play', onClick: onAir.loaded ? togglePlay : press, disabled: !canPlay, testId: 'onair-play' } : undefined}
      secondary={onAir?.loaded ? { label: 'Now playing', onClick: openNowPlaying } : undefined}
      arriveKey={onAir && entry ? entry.id : undefined}
      summary={summary}
      summaryTestId="onair-pills"
    />
  );
}
