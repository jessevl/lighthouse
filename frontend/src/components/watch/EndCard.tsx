/**
 * @file EndCard.tsx
 * @description The end card: when a video ends, ours covers the frame, so YouTube's end screen and related videos never show. It offers the next video in Watch later and a way back; it does not count down. A little set on its slab stands at the right of a wide card (a vignette in the dark palette, glowing while a next video waits, dark for "The end"); on a narrow card it is left out. Play all moves on by itself, and nothing else does.
 * Used by: VideoHost.
 */
import { EndSetPicture } from '@/components/pictures/LazyPictures';
import { useChannels } from '@/stores/feeds';
import { useMediaStore } from '@/stores/media';
import { clock } from '@/lib/youtube/format';
import { nextInQueue, nextInSession } from '@/lib/youtube/chapters';
import { useVideoStore } from '@/lib/youtube/store';
import { getOrigin, originLabel } from './origin';
import { openVideo } from './open-video';
import { Thumb } from './Thumb';
import { useShownTitle } from './useCalm';

export function EndCard() {
  const entry = useVideoStore((s) => s.entry);
  const queue = useMediaStore((s) => s.watchLater);
  const setView = useMediaStore((s) => s.setWatchView);
  const channels = useChannels();
  const session = useVideoStore((s) => s.session);
  const next = session ? nextInSession(session, entry?.id ?? null) : (nextInQueue(queue, entry?.id ?? null)?.entry ?? null);
  const shown = useShownTitle(next?.title ?? '');
  const origin = getOrigin();
  const back = originLabel(origin, channels.find((c) => c.id === origin.feedId)?.title);
  const minutes = next?.duration ? `${Math.max(1, Math.round(next.duration / 60))} min` : '';
  return (
    <div className="wt-end" data-testid="end-card">
      <span className="wt-end-set dark" data-testid="end-set">
        <EndSetPicture next={!!next} />
      </span>
      <div className="wt-end-body">
        {next ? (
          <>
            <span className="wt-end-th">
              <Thumb src={next.image_url} seed={next.feed_id} entryId={next.id} />
              {next.duration ? <span className="wt-dur">{clock(next.duration)}</span> : null}
            </span>
            <span className="wt-end-text">
              <span className="wt-end-kick">Next in Watch later</span>
              <span className="wt-end-title">{shown.text}</span>
              <span className="wt-end-meta">{[next.feed?.title, minutes].filter(Boolean).join(' · ')}</span>
              <span className="wt-end-btns">
                <button type="button" className="wt-end-play" onClick={() => openVideo(next)}>
                  Play
                </button>
                <button type="button" className="wt-end-back" onClick={() => setView(origin)}>
                  Back to {back}
                </button>
              </span>
            </span>
          </>
        ) : (
          <span className="wt-end-text">
            <span className="wt-end-kick">The end</span>
            <span className="wt-end-title">That was the last one in Watch later.</span>
            <span className="wt-end-btns">
              <button type="button" className="wt-end-play" onClick={() => setView(origin)}>
                Back to {back}
              </button>
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
