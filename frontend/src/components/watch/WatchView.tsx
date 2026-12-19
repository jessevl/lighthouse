/**
 * @file WatchView.tsx
 * @description The Watch stage: New, Watch later, History, a channel's page (or the list of channels) and the video page. Each view draws its own bar and foot line on the desktop. On the phone the view's root is the one scroller under PhoneShell's header: Watch names the header (title, subtitle, back, the + to add a channel), the segmented row (New, Later, Channels) sits at the top, and a page with its own heading (a channel, a video) asks for the compact header. Watch opens on New, or on Watch later when New is empty and something waits there. The iframe lives in VideoHost, not here. Live broadcasts (the `tv` view) is opt-in (`liveBroadcasts`) and loaded only then (components/tv/LazyTv); with it off its tab is gone and its view is New. With the lights down on the video page or Live broadcasts (lib/youtube/layout) the view takes the dark theme's tokens (`dark`) and `data-lights="down"`, so the bar, the page and the foot line all dim together; e-ink has no lights.
 * Used by: routes/_app.
 */
/* eslint-disable react-refresh/only-export-components -- the tab list and phoneTabFor are the view's own model, kept beside it */
import { useEffect, useRef } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { PhoneSegments } from '@/components/shell/mobile/PhoneSegments';
import { usePhoneHeader } from '@/components/shell/mobile/usePhoneHeader';
import { usePhoneShell } from '@/components/shell/usePhoneShell';
import { useVideoLayout } from '@/lib/youtube/layout';
import { useVideoStore } from '@/lib/youtube/store';
import { useSettingsStore } from '@/stores/settings';
import { useChannels } from '@/stores/feeds';
import { useMediaStore, type WatchViewName } from '@/stores/media';
import { videoCount } from '@/lib/youtube/format';
import '@/components/shell/media-views.css';
import './watch.css';
import { ChannelPage } from './ChannelPage';
import { NewGrid } from './NewGrid';
import { getOrigin, rememberOrigin } from './origin';
import { VideoPage } from './VideoPage';
import { WatchHistory } from './WatchHistory';
import { LazyTvView } from '@/components/tv/LazyTv';
import { WatchLater } from './WatchLater';
import { WatchSearch } from './WatchSearch';

export type PhoneTab = 'new' | 'later' | 'channels' | 'tv';

export const WATCH_TABS: ReadonlyArray<{ value: PhoneTab; label: string }> = [
  { value: 'new', label: 'New' },
  { value: 'later', label: 'Later' },
  { value: 'channels', label: 'Channels' },
  { value: 'tv', label: 'Live' },
];

/** The phone's tabs: Live only while Live broadcasts is switched on. */
export const watchTabs = (live: boolean) => WATCH_TABS.filter((t) => live || t.value !== 'tv');

/** Which phone tab a view belongs to. */
export function phoneTabFor(name: WatchViewName): PhoneTab {
  if (name === 'later') return 'later';
  if (name === 'tv' || name === 'tvplay') return 'tv';
  if (name === 'channel' || name === 'history') return 'channels';
  return 'new';
}

/** The first visit per session may redirect to Watch later; after that the choice is yours. */
let openedOnce = false;

/** The compact phone title is one short pill: a long name is cut with an ellipsis rather than clipped on both sides. */
const fitTitle = (t: string, max = 22): string => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);

export function WatchView({ onAdd }: { onAdd?: () => void }) {
  const view = useMediaStore((s) => s.watchView);
  const setView = useMediaStore((s) => s.setWatchView);
  const summary = useMediaStore((s) => s.summary);
  const channels = useChannels();
  const playingEntry = useVideoStore((s) => s.entry);
  const phone = usePhoneShell();
  const lightsOn = useVideoLayout((s) => s.lights);
  const eink = useSettingsStore((s) => s.einkMode);
  const live = useSettingsStore((s) => s.liveBroadcasts);
  // The lights are one setting for the video page and Live broadcasts.
  const lightsDown = lightsOn && !eink && ((view.name === 'video' && view.entryId != null) || (view.name === 'tvplay' && live));
  const rootRef = useRef<HTMLDivElement>(null);
  rememberOrigin(view);

  // On the phone the view's root is the scroller: each page starts at its top.
  useEffect(() => {
    if (phone) rootRef.current?.scrollTo({ top: 0 });
  }, [phone, view.name, view.entryId, view.feedId]);

  useEffect(() => {
    void useMediaStore.getState().load('watch_later');
    void useMediaStore.getState().refreshSummary();
  }, []);

  useEffect(() => {
    if (openedOnce || !summary) return;
    openedOnce = true;
    const state = useMediaStore.getState();
    if (state.watchView.name === 'new' && summary.watch.new === 0 && summary.watch.watch_later > 0) state.setWatchView({ name: 'later' });
  }, [summary]);

  // The phone header: a page with its own heading (a channel, a video) gets the compact header and a way back.
  const isVideo = view.name === 'video' && view.entryId != null;
  const isChannel = view.name === 'channel' && view.feedId != null;
  const isHistory = view.name === 'history';
  const isSearch = view.name === 'search';
  const ownHeading = isVideo || isChannel || isSearch;
  const videoFeed = isVideo && playingEntry?.id === view.entryId ? channels.find((c) => c.id === playingEntry?.feed_id) : undefined;
  const laterCount = useMediaStore((s) => s.watchLater.length);
  const header = isVideo
    ? { title: fitTitle(videoFeed?.title ?? 'Watch'), onBack: () => useMediaStore.getState().setWatchView(getOrigin()) }
    : isChannel
      ? { title: fitTitle(channels.find((c) => c.id === view.feedId)?.title ?? 'Channel'), onBack: () => useMediaStore.getState().setWatchView({ name: 'channel' }) }
      : isSearch
        ? { title: 'Search YouTube', onBack: () => useMediaStore.getState().setWatchView({ name: 'new' }) }
      : isHistory
        ? { title: 'History', onBack: () => useMediaStore.getState().setWatchView({ name: 'channel' }) }
        : { title: 'Watch', subtitle: view.name === 'later' && laterCount > 0 ? `Watch later · ${videoCount(laterCount)}` : summary?.watch.new ? `${summary.watch.new.toLocaleString('en-GB')} new` : undefined };
  usePhoneHeader(
    {
      ...header,
      backLabel: 'Back',
      compact: ownHeading,
      actions:
        !ownHeading ? (
          <>
            <button type="button" className="lh-pb" onClick={() => setView({ name: 'search' })} aria-label="Search YouTube" title="Search YouTube" data-testid="watch-search-open">
              <LineIcon name="discover" size={19} inherit />
            </button>
            {onAdd ? (
              <button type="button" className="lh-pb" onClick={onAdd} aria-label="Add a channel or playlist" title="Add a channel or playlist" data-testid="watch-add">
                <LineIcon name="plus" size={19} inherit />
              </button>
            ) : null}
          </>
        ) : undefined,
    },
    phone,
  );

  const newCount = summary?.watch.new ?? 0;
  const segments =
    phone && !ownHeading && !isHistory ? (
      <div className="lh-media-segs">
        <PhoneSegments
          value={phoneTabFor(view.name)}
          onChange={(tab) => setView(tab === 'channels' ? { name: 'channel' } : { name: tab })}
          ariaLabel="Watch"
          segments={watchTabs(live).map((t) => (t.value === 'new' && newCount ? { ...t, label: `New · ${newCount.toLocaleString('en-GB')}` } : t))}
        />
      </div>
    ) : null;

  let content;
  switch (view.name) {
    case 'later':
      content = <WatchLater phone={phone} />;
      break;
    case 'history':
      content = <WatchHistory phone={phone} />;
      break;
    case 'tv':
    case 'tvplay':
      // Live broadcasts is opt-in: with the setting off its views are New.
      content = live ? <LazyTvView phone={phone} page={view.name === 'tvplay' ? 'player' : 'guide'} /> : <NewGrid phone={phone} />;
      break;
    case 'search':
      content = <WatchSearch key={view.query ?? ''} phone={phone} initialQuery={view.query} />;
      break;
    case 'channel':
      content = <ChannelPage feedId={view.feedId} phone={phone} />;
      break;
    case 'video':
      content = view.entryId != null ? <VideoPage entryId={view.entryId} phone={phone} /> : <NewGrid phone={phone} />;
      break;
    default:
      content = <NewGrid phone={phone} />;
  }

  return (
    <div
      ref={rootRef}
      className={`lh-media-view wt-view${phone ? ' lh-media-phone' : ''}${lightsDown ? ' dark' : ''}`}
      data-lights={lightsDown ? 'down' : undefined}
      data-testid="watch-view"
      data-view={view.name}
      data-phone={phone}
      data-phone-scroll={phone ? '' : undefined}
      data-compact={phone && ownHeading ? 'true' : undefined}
    >
      {segments}
      {content}
    </div>
  );
}
