/**
 * @file WatchBand.tsx
 * @description The hero of Watch later (shell/QueueHero, shared with Up next): the video on show (the one loaded, else
 * the next in line) with its own picture and a glow of its colours, its channel, its progress and time left, Play
 * (Pause, Resume) and Open video while one is loaded, and a summary line (how many follow, the time in all, how many
 * wait in New, which opens New); the little cinema's clay picture stands at the right. The picture is decoration: the
 * Play button does what a press on the cinema's screen does, so nothing is lost without a pointer. Loaded lazily by
 * WatchLater, so the entry chunk does not carry it.
 *
 * Used by: WatchLater.
 */
import { artUrl } from '@/lib/art';
import { useMemo } from 'react';
import { CinemaPicture } from '@/components/pictures/LazyPictures';
import { QueueHero } from '@/components/shell/QueueHero';
import { cinemaModel, cinemaPress } from '@/lib/pictures/cinema';
import { videoEngine } from '@/lib/youtube/engine';
import { clock, formatRuntime, timeLeft } from '@/lib/youtube/format';
import { useVideoStore } from '@/lib/youtube/store';
import { defaultHue, useHuesStore } from '@/stores/hues';
import { useMediaStore } from '@/stores/media';
import type { Entry, QueueItem } from '@/types/api';
import { openVideo } from './open-video';
import { Thumb } from './Thumb';

interface WatchBandProps {
  items: readonly QueueItem[];
  /** Seconds still to watch in the whole of Watch later. */
  left: number;
  newCount: number;
  phone: boolean;
}

const count = (n: number) => n.toLocaleString('en-GB');

export function WatchBand({ items, left, newCount, phone }: WatchBandProps) {
  const feedHues = useHuesStore((s) => s.feedHues);
  const setView = useMediaStore((s) => s.setWatchView);
  const loaded = useVideoStore((s) => s.entry);
  const playing = useVideoStore((s) => s.playing);
  // The position changes four times a second; the band needs a whole percent, so only that is read.
  const pct = useVideoStore((s) => (s.duration > 0 ? Math.round(Math.min(1, s.position / s.duration) * 100) : 0));
  const model = useMemo(
    () => cinemaModel({ video: { entry: loaded, playing, position: pct, duration: 100 }, later: items, newCount, hueOf: (id) => feedHues[id] ?? defaultHue(id) }),
    [loaded, playing, pct, items, newCount, feedHues],
  );
  const press = () => {
    const what = cinemaPress(!!loaded, items);
    if (what?.do === 'toggle') videoEngine.toggle();
    else if (what?.do === 'open') openVideo(what.entry);
  };
  const next = items.find((i) => i.entry)?.entry as Entry | undefined;
  const entry = loaded ?? next;
  const fraction = loaded ? pct / 100 : (next?.progress?.fraction ?? 0);
  const shownPct = Math.round(fraction * 100);
  const kicker = loaded ? (playing ? 'Now playing' : 'Paused') : shownPct > 0 ? 'Continue watching' : 'Next up';
  const length = entry?.duration ? formatRuntime(entry.duration) : '';
  const rest = entry?.duration && shownPct > 0 ? timeLeft(entry.duration, entry.duration * fraction) : '';

  const after = Math.max(0, items.length - (entry && items.some((i) => i.entry_id === entry.id) ? 1 : 0));
  const summary = (
    <>
      {after > 0 ? `Then ${count(after)} more` : 'The last one'}
      {left > 0 ? ` · ${formatRuntime(left)} in all` : ''}
      {newCount > 0 ? (
        <>
          {' · '}
          <button type="button" onClick={() => setView({ name: 'new' })}>
            {count(newCount)} new
          </button>
        </>
      ) : null}
    </>
  );

  return (
    <QueueHero
      testId="watch-band"
      ariaLabel="Watching"
      phone={phone}
      desk={<CinemaPicture model={model} onPress={press} />}
      deskTestId="cinema"
      art={entry ? { node: <Thumb src={entry.image_url} seed={entry.feed_id} entryId={entry.id} px={196} />, shape: 'video', onPress: press, corner: entry.duration ? clock(entry.duration) : undefined } : null}
      glow={(entry?.image_url && artUrl('entry', entry.id, 64)) || entry?.image_url}
      kicker={[kicker, entry?.feed?.title].filter(Boolean).join(' · ')}
      title={entry?.title ?? 'Nothing to watch yet'}
      fraction={entry && (shownPct > 0 || loaded) ? fraction : null}
      detail={shownPct > 0 || loaded ? rest || length : length}
      playing={playing}
      primary={entry ? { label: playing ? 'Pause' : loaded || shownPct > 0 ? 'Resume' : 'Play', onClick: press, testId: 'watch-band-play' } : undefined}
      secondary={loaded ? { label: 'Open video', onClick: () => setView({ name: 'video', entryId: loaded.id }) } : undefined}
      summary={summary}
      summaryTestId="watch-pills"
    />
  );
}
