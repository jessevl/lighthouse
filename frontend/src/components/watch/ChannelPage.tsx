/**
 * @file ChannelPage.tsx
 * @description A channel and the list of channels. The page opens with the channel's header: its avatar, name, description and how many of its videos are here, Open on YouTube and Unsubscribe (with a confirm). Its rules (where new videos go, speed, Skip sponsors with a hint naming the categories ticked in Settings, Allow Shorts) sit in a "Channel settings" disclosure, with the same segmented choices and stepper as a show's page in Listen. Its latest videos follow as a grid. Without a channel it is the list of channels (the phone's Channels tab, and Manage channels on the desktop).
 * Used by: WatchView.
 */
/* eslint-disable react-refresh/only-export-components -- stepSpeed is the page's rule, exported for its tests */
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/api/client';
import { StageBar } from '@/components/shell/StageBar';
import { EmptyState } from '@/components/ui/EmptyState';
import { FootLine } from '@/components/ui/FootLine';
import { LineIcon } from '@/icons/LineIcon';
import { enqueue } from '@/lib/player/api';
import { isPlaylist, playlistOrder, playlistOwner } from '@/lib/youtube/playlist';
import { rateLabel } from '@/lib/youtube/chapters';
import { setCachedRules, skipHint } from '@/lib/youtube/sponsor';
import { useChannels, useFeedsStore } from '@/stores/feeds';
import { useMediaStore } from '@/stores/media';
import { useSettingsStore } from '@/stores/settings';
import { useToastsStore } from '@/stores/toasts';
import type { Arrival, Entry, FeedMediaRules } from '@/types/api';
import { openVideo, playSession } from './open-video';
import { followedChannelOf, useChannelAvatar } from '@/lib/youtube/channel-avatar';
import { ChannelAvatar, channelUrl, PlaylistMark, PlaylistPicture } from './Thumb';
import { VideoTile } from './VideoTile';
import { countByFeed, useWatchNew } from './watch-new';

function say(message: string): void {
  useToastsStore.getState().push({ message, durationMs: 3500 });
}

const ARRIVALS: { value: Arrival; label: string }[] = [
  { value: 'new', label: 'New' },
  { value: 'up_next', label: 'Watch later' },
  { value: 'library', label: 'Library' },
];

/** A speed one step up or down (0.05 apart, 0.5× to 3×), as on a show's page. */
export const stepSpeed = (speed: number, delta: 1 | -1): number => Math.round(Math.max(0.5, Math.min(3, speed + delta * 0.05)) * 100) / 100;

function Rule({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="wt-rule">
      <span className="wt-rule-text">
        <span className="wt-rule-label">{label}</span>
        {hint ? <span className="wt-rule-hint">{hint}</span> : null}
      </span>
      {children}
    </div>
  );
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="wt-switch" data-on={on || undefined} onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

function Rules({ feedId, playlist }: { feedId: string; playlist: boolean }) {
  const [rules, setRules] = useState<FeedMediaRules | null>(null);
  const sponsorCategories = useSettingsStore((s) => s.sponsorCategories);
  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a fetch effect: the previous channel's rules are dropped as the next load starts
    setRules(null);
    api
      .getFeedMedia(feedId)
      .then((r) => alive && setRules(r))
      .catch(() => alive && say('Could not load the rules for this channel'));
    return () => {
      alive = false;
    };
  }, [feedId]);

  const change = (patch: Partial<FeedMediaRules>) => {
    if (!rules) return;
    const before = rules;
    setRules({ ...rules, ...patch });
    api
      .updateFeedMedia(feedId, patch)
      .then((saved) => {
        setRules(saved);
        setCachedRules(feedId, saved);
      })
      .catch(() => {
        setRules(before);
        say('Could not save that rule');
      });
  };

  if (!rules) return <div className="wt-rules" aria-busy="true" />;
  return (
    <div className="wt-rules" data-testid="channel-rules" role="group" aria-label={playlist ? "This playlist's rules" : "This channel's rules"}>
      <Rule label="New videos go to" hint={playlist ? 'Videos added to the playlist later. The ones it holds now are in its page.' : undefined}>
        <span className="lh-seg" role="group" aria-label="New videos go to">
          {ARRIVALS.map((a) => (
            <button key={a.value} type="button" className="lh-sb" aria-pressed={rules.arrival === a.value} onClick={() => change({ arrival: a.value })}>
              {a.label}
            </button>
          ))}
        </span>
      </Rule>
      <Rule label="Speed" hint="Every video from this channel starts at this speed.">
        <span className="wt-step" data-value={rules.speed}>
          <button type="button" aria-label="Slower" disabled={rules.speed <= 0.5} onClick={() => change({ speed: stepSpeed(rules.speed, -1) })}>
            −
          </button>
          <span aria-live="polite">{rateLabel(rules.speed)}</span>
          <button type="button" aria-label="Faster" disabled={rules.speed >= 3} onClick={() => change({ speed: stepSpeed(rules.speed, 1) })}>
            +
          </button>
        </span>
      </Rule>
      <Rule label="Skip sponsors" hint={`${skipHint(sponsorCategories)} Choose what counts in Settings, Listen and Watch.`}>
        <Switch on={rules.skip_sponsors} label="Skip sponsors" onChange={(on) => change({ skip_sponsors: on })} />
      </Rule>
      {playlist ? null : (
        <Rule label="Allow Shorts" hint="Shorts are left out unless you allow them.">
          <Switch on={rules.allow_shorts} label="Allow Shorts" onChange={(on) => change({ allow_shorts: on })} />
        </Rule>
      )}
    </div>
  );
}

function useLatest(feedId: string, playlist: boolean): { entries: Entry[]; total: number; loaded: boolean } {
  const [state, setState] = useState<{ entries: Entry[]; total: number; loaded: boolean }>({ entries: [], total: 0, loaded: false });
  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a fetch effect: the previous channel's stories are dropped as the next load starts
    setState({ entries: [], total: 0, loaded: false });
    api
      .getFeedEntries(feedId, { limit: playlist ? 200 : 30, order: 'published_at', direction: 'desc' })
      .then((res) => {
        const kept = res.entries.filter((e) => e.media_state !== 'held' && e.media_state !== 'skipped' && e.status !== 'removed');
        if (alive) setState({ entries: playlist ? playlistOrder(kept) : kept, total: res.total ?? res.entries.length, loaded: true });
      })
      .catch(() => alive && setState((s) => ({ ...s, loaded: true })));
    return () => {
      alive = false;
    };
  }, [feedId, playlist]);
  return state;
}

function Channel({ feedId, phone }: { feedId: string; phone: boolean }) {
  const channels = useChannels();
  const feed = channels.find((c) => c.id === feedId);
  const setView = useMediaStore((s) => s.setWatchView);
  const waiting = useWatchNew((s) => s.entries);
  const [confirming, setConfirming] = useState(false);
  const [settings, setSettings] = useState(false);
  const playlist = isPlaylist(feed);
  const latest = useLatest(feedId, playlist);
  const owner = useMemo(() => playlistOwner(latest.entries), [latest.entries]);
  const ownerEntry = latest.entries.find((e) => e.author === owner);
  const ownerChannel = playlist ? followedChannelOf(channels, ownerEntry?.media_meta?.channel_id, owner) : undefined;
  const ownerPicture = useChannelAvatar(ownerEntry?.media_meta?.channel_id, !playlist || !!ownerChannel?.artwork_url);
  const [busy, setBusy] = useState(false);
  /** Watch later all: adds the playlist's videos to Watch later in its order, last. Play all does not touch Watch later: it plays the playlist as its own session. */
  const queueAll = async () => {
    if (busy || latest.entries.length === 0) return;
    setBusy(true);
    try {
      for (const e of latest.entries) await api.addToQueue({ queue: 'watch_later', kind: 'video', entry_id: e.id, title: e.title, at: 'last' });
      await useMediaStore.getState().load('watch_later');
      void useMediaStore.getState().refreshSummary();
      say(`Added ${latest.entries.length} videos to Watch later`);
    } catch {
      say('Could not add the playlist to Watch later');
    } finally {
      setBusy(false);
    }
  };
  const fresh = useMemo(() => waiting.filter((e) => e.feed_id === feedId).length, [waiting, feedId]);
  // Another channel starts with its confirmation and settings closed.
  const [seenFeedId, setSeenFeedId] = useState(feedId);
  if (seenFeedId !== feedId) {
    setSeenFeedId(feedId);
    setConfirming(false);
    setSettings(false);
  }

  const unsubscribe = async () => {
    if (!feed) return;
    await useFeedsStore.getState().deleteFeed(feed.id);
    say(`Unsubscribed from ${feed.title}`);
    void useWatchNew.getState().load();
    void useMediaStore.getState().refreshSummary();
    setView({ name: 'channel' });
  };

  if (!feed) {
    return (
      <div className="wt-body">
        <div className="wt-empty">
          <EmptyState kind="queue" scene="aerial" size="full" title="No such channel" testId="watch-empty">
            This channel is not in your list any more.
          </EmptyState>
        </div>
      </div>
    );
  }
  const url = channelUrl(feed);
  const count = latest.total ? `${latest.total.toLocaleString('en-GB')} ${latest.total === 1 ? 'video' : 'videos'} here` : '';
  return (
    <>
      {phone ? null : (
        <StageBar icon={playlist ? <PlaylistPicture artwork={feed.artwork_url} feedId={feed.id} height={22} /> : <ChannelAvatar artwork={feed.artwork_url} feedId={feed.id} size={22} />} title={feed.title} meta={playlist ? 'Playlist' : 'Channel'} onBack={() => setView({ name: 'channel' })} />
      )}
      <div className="wt-body" data-testid="watch-channel">
        <header className="wt-chhead">
          {playlist ? <PlaylistPicture artwork={feed.artwork_url} feedId={feed.id} height={phone ? 64 : 88} /> : <ChannelAvatar artwork={feed.artwork_url} feedId={feed.id} size={phone ? 64 : 88} />}
          <div className="wt-chhead-text">
            <h2>{feed.title}</h2>
            <span className="wt-chhead-meta">
              {playlist && owner ? <ChannelAvatar artwork={ownerChannel?.artwork_url || ownerPicture} feedId={ownerChannel?.id ?? ownerEntry?.media_meta?.channel_id ?? feed.id} own={!!ownerChannel?.artwork_url} size={18} name={owner} /> : null}
              {[playlist ? (owner ? `Playlist by ${owner}` : 'Playlist') : '', count, fresh ? `${fresh} new` : ''].filter(Boolean).join(' · ')}
            </span>
            {feed.description ? <p className="wt-chhead-desc">{feed.description}</p> : null}
            <span className="wt-chhead-acts">
              {playlist ? (
                <>
                  <button type="button" className="lh-tool wt-pill wt-ink" onClick={() => playSession(latest.entries)} disabled={latest.entries.length === 0} title="Plays the playlist in its order; Watch later stays as it is" data-testid="playlist-play-all">
                    <LineIcon name="playsolid" size={13} />
                    Play all
                  </button>
                  <button type="button" className="lh-tool wt-pill" onClick={() => void queueAll()} disabled={busy || latest.entries.length === 0} data-testid="playlist-later-all">
                    <LineIcon name="upnext" size={14} />
                    Watch later all
                  </button>
                </>
              ) : null}
              <button type="button" className="lh-tool wt-pill" aria-expanded={settings} aria-controls="wt-channel-settings" onClick={() => setSettings((s) => !s)} data-testid="channel-settings">
                <LineIcon name="settings" size={14} />
                {playlist ? 'Playlist settings' : 'Channel settings'}
                <LineIcon name={settings ? 'chevup' : 'chevdown'} size={12} />
              </button>
              {url ? (
                <a className="lh-tool wt-pill" href={url} target="_blank" rel="noopener noreferrer">
                  Open on YouTube ↗
                </a>
              ) : null}
              {confirming ? (
                <span className="wt-confirm">
                  <span>Unsubscribe from {feed.title}?</span>
                  <button type="button" className="lh-tool wt-pill wt-ink" onClick={() => void unsubscribe()}>
                    Unsubscribe
                  </button>
                  <button type="button" className="lh-tool wt-pill" onClick={() => setConfirming(false)}>
                    Keep it
                  </button>
                </span>
              ) : (
                <button type="button" className="lh-tool wt-pill wt-quietpill" onClick={() => setConfirming(true)} data-testid="unsubscribe">
                  Unsubscribe
                </button>
              )}
            </span>
          </div>
        </header>
        {settings ? (
          <div id="wt-channel-settings" className="wt-settings">
            <Rules feedId={feed.id} playlist={playlist} />
          </div>
        ) : null}
        {!latest.loaded ? null : latest.entries.length === 0 ? (
          <p className="wt-quiet">{playlist ? 'No videos from this playlist yet.' : 'No videos from this channel yet.'}</p>
        ) : (
          <section aria-label={playlist ? 'Videos in the playlist' : 'Latest videos'}>
            <h3 className="wt-dayhead">{playlist ? 'In playlist order' : 'Latest'}</h3>
            <div className="wt-grid">
              {latest.entries.map((entry) => (
                <VideoTile key={entry.id} entry={entry} onOpen={openVideo} onLater={(e) => enqueue('video', e, 'last')} hideChannel={!playlist} />
              ))}
            </div>
          </section>
        )}
      </div>
      {phone ? null : <FootLine left={<b>{feed.title}</b>} middle={<span>{playlist ? 'Rules apply to videos added to this playlist.' : 'Rules apply to new videos from this channel.'}</span>} />}
    </>
  );
}

function ChannelList({ phone }: { phone: boolean }) {
  const all = useChannels();
  const channels = all.filter((c) => !isPlaylist(c));
  const playlists = all.filter((c) => isPlaylist(c));
  const entries = useWatchNew((s) => s.entries);
  const setView = useMediaStore((s) => s.setWatchView);
  const counts = useMemo(() => countByFeed(entries), [entries]);
  useEffect(() => {
    if (!useWatchNew.getState().loaded) void useWatchNew.getState().load();
  }, []);
  return (
    <>
      {phone ? null : <StageBar icon={<LineIcon name="watch" size={20} />} title="Channels" meta={channels.length ? String(channels.length) : undefined} onBack={() => setView({ name: 'new' })} />}
      <div className="wt-body" data-testid="watch-channels">
        {channels.length === 0 && playlists.length === 0 ? (
          <div className="wt-empty">
            <EmptyState kind="queue" scene="aerial" size="full" title="No channels yet" testId="watch-empty">
              Follow a YouTube channel and its new videos arrive in New.
            </EmptyState>
          </div>
        ) : (
          <div className="wt-list" role="list">
            {channels.map((c) => (
              <button key={c.id} type="button" role="listitem" className="wt-chrow" onClick={() => setView({ name: 'channel', feedId: c.id })}>
                <ChannelAvatar artwork={c.artwork_url} feedId={c.id} size={40} />
                <span className="wt-chrow-text">
                  <span className="wt-chrow-title">{c.title}</span>
                  {c.description ? <span className="wt-chrow-desc">{c.description}</span> : null}
                </span>
                {counts[c.id] ? <span className="wt-chrow-count">{counts[c.id]} new</span> : null}
                <LineIcon name="chevright" size={14} className="wt-chev" />
              </button>
            ))}
          </div>
        )}
        {playlists.length > 0 ? (
          <>
            <h3 className="wt-dayhead">
              Playlists <span className="wt-dayhead-n">{playlists.length}</span>
            </h3>
            <div className="wt-list" role="list" aria-label="Playlists">
              {playlists.map((c) => (
                <button key={c.id} type="button" role="listitem" className="wt-chrow" onClick={() => setView({ name: 'channel', feedId: c.id })}>
                  <PlaylistMark feedId={c.id} size={40} />
                  <span className="wt-chrow-text">
                    <span className="wt-chrow-title">{c.title}</span>
                  </span>
                  {counts[c.id] ? <span className="wt-chrow-count">{counts[c.id]} new</span> : null}
                  <LineIcon name="chevright" size={14} className="wt-chev" />
                </button>
              ))}
            </div>
          </>
        ) : null}
        {phone ? (
          <button type="button" className="wt-chrow wt-chrow-history" onClick={() => setView({ name: 'history' })}>
            <LineIcon name="recent" size={20} />
            <span className="wt-chrow-title">History</span>
            <LineIcon name="chevright" size={14} className="wt-chev" />
          </button>
        ) : null}
      </div>
      {phone ? null : <FootLine left={<b>Channels</b>} middle={<span>{channels.length ? 'Pick one to set its rules.' : ''}</span>} />}
    </>
  );
}

export function ChannelPage({ feedId, phone }: { feedId?: string; phone: boolean }) {
  return feedId == null ? <ChannelList phone={phone} /> : <Channel feedId={feedId} phone={phone} />;
}
