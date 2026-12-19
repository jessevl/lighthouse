/**
 * @file FeedFront.tsx
 * @description A feed's front page: at the head of the list when one feed is open, and it scrolls away with the list. The feed's pattern as a band, its name in Literata with a link to the site, one line (cadence, unread, how much you finish), "Best this month" as up to three rows, and, when the last 40 were all skipped, a quiet card offering to pause the feed (with Undo; "Keep it" is remembered per feed).
 * Used by: routes/_app (above a single feed's list, through EntryList's header slot).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/api/client';
import { FeedIcon } from '@/components/feeds/FeedIcon';
import { FeedPattern } from '@/components/ui/FeedPattern';
import { hueVar } from '@frameer/lib/hues';
import { LineIcon } from '@/icons/LineIcon';
import { frontLine, finishRate, keepFeed, keptFeeds, shouldOfferPause } from '@/lib/feed-front';
import { STORY_PROGRESS_CHANGED, allStoryProgress } from '@/lib/story-progress';
import { useFeedsStore } from '@/stores/feeds';
import { useFeedHue } from '@/stores/hues';
import { toastUndo } from '@/stores/toasts';
import type { FeedStats } from '@/types/api';
import './feed-front.css';

interface FeedFrontProps {
  feedId: string;
  /** Open a story by id (the list's own handler). */
  onOpenStory: (id: string) => void;
}

export function FeedFront({ feedId, onOpenStory }: FeedFrontProps) {
  const feed = useFeedsStore((s) => s.feeds.find((f) => f.id === feedId));
  const updateFeed = useFeedsStore((s) => s.updateFeed);
  const hue = useFeedHue(feedId);
  const [loaded, setLoaded] = useState<{ feedId: string; stats: FeedStats } | null>(null);
  // Stats of another feed are not shown while the next ones load.
  const stats = loaded?.feedId === feedId ? loaded.stats : null;
  const [progressTick, setProgressTick] = useState(0);
  const [kept, setKept] = useState<string[]>(() => keptFeeds());

  useEffect(() => {
    let live = true;
    api.getFeedStats(feedId).then((s) => live && setLoaded({ feedId, stats: s })).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [feedId]);

  useEffect(() => {
    const bump = () => setProgressTick((n) => n + 1);
    window.addEventListener(STORY_PROGRESS_CHANGED, bump);
    return () => window.removeEventListener(STORY_PROGRESS_CHANGED, bump);
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- progressTick is the change counter of the stored progress, not a value read here
  const records = useMemo(() => allStoryProgress(), [progressTick, feedId]);
  const line = stats ? frontLine(stats, finishRate(feedId, records)) : '';
  const offerPause = !!stats && !feed?.disabled && !kept.includes(feedId) && shouldOfferPause(stats, records);

  const pause = useCallback(async () => {
    try {
      await updateFeed(feedId, { disabled: true });
    } catch {
      return;
    }
    toastUndo(`Paused ${feed?.title ?? 'the feed'}`, () => {
      void updateFeed(feedId, { disabled: false });
    });
  }, [feedId, feed?.title, updateFeed]);

  const keep = useCallback(() => {
    keepFeed(feedId);
    setKept(keptFeeds());
  }, [feedId]);

  if (!feed) return null;

  return (
    <section className="lh-ff lh-card" aria-label={`${feed.title}, front page`} data-testid="feed-front">
      <div className="lh-ff-band">
        <FeedPattern feedId={feedId} width={360} height={72} />
      </div>
      <div className="lh-ff-body">
        <div className="lh-ff-name">
          <span className="lh-ff-fav" style={{ background: hueVar(hue, 'fill'), boxShadow: `0 0 0 1.5px ${hueVar(hue, 'stroke')}` }}>
            <FeedIcon feedId={feed.id} iconId={feed.icon?.icon_id} size={20} />
          </span>
          <h2 className="lh-ff-title">{feed.title}</h2>
          {feed.site_url && (
            <a className="lh-ff-site" href={feed.site_url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${feed.title} in a new tab`}>
              <LineIcon name="openoriginal" size={14} />
              <span>Visit site</span>
            </a>
          )}
        </div>
        {line && <p className="lh-ff-line" data-testid="feed-front-line">{line}</p>}

        {stats && stats.best_30d.length > 0 && (
          <div className="lh-ff-best">
            <h3 className="lh-ff-h">Best this month</h3>
            <ul>
              {stats.best_30d.map((b) => (
                <li key={b.id}>
                  <button type="button" className="lh-ff-row" onClick={() => onOpenStory(b.id)}>
                    <span className="lh-ff-rt">{b.title || 'Untitled'}</span>
                    <span className="lh-ff-rm">{b.reading_time > 0 ? `${b.reading_time} min` : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {offerPause && (
          <div className="lh-ff-prune" data-testid="feed-front-prune">
            <p>You&rsquo;ve skipped the last 40 &middot; Pause this feed?</p>
            <div className="lh-ff-actions">
              <button type="button" className="lh-ff-btn" onClick={() => void pause()}>Pause</button>
              <button type="button" className="lh-ff-btn quiet" onClick={keep}>Keep it</button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
