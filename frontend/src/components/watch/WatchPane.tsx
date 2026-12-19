/**
 * @file WatchPane.tsx
 * @description The Watch pane: New and Watch later with their counts, History, TV (live channels), then the channels you follow in your order, a dot on each that has something new, and Manage channels at the foot.
 * Used by: DesktopShell (PaneFor).
 */
import { useEffect, useMemo } from 'react';
import { PaneFrame, PaneRow, PaneSection } from '@/components/shell/PaneParts';
import type { PaneActions } from '@/components/shell/panes';
import { isPlaylist } from '@/lib/youtube/playlist';
import { useChannels } from '@/stores/feeds';
import { useMediaStore, type WatchViewName } from '@/stores/media';
import { useSettingsStore } from '@/stores/settings';
import '@/components/shell/media-views.css';
import './watch.css';
import { ChannelAvatar } from './Thumb';
import { countByFeed, useWatchNew } from './watch-new';

const ROWS: { id: WatchViewName; label: string; icon: 'inbox' | 'upnext' | 'recent' | 'tv' | 'discover' }[] = [
  { id: 'new', label: 'New', icon: 'inbox' },
  { id: 'later', label: 'Watch later', icon: 'upnext' },
  { id: 'history', label: 'History', icon: 'recent' },
  { id: 'search', label: 'Search YouTube', icon: 'discover' },
  { id: 'tv', label: 'Live broadcasts', icon: 'tv' },
];

export function WatchPane({ actions }: { actions?: Pick<PaneActions, 'onAddFeed'> }) {
  const view = useMediaStore((s) => s.watchView);
  const setView = useMediaStore((s) => s.setWatchView);
  const summary = useMediaStore((s) => s.summary);
  // Live broadcasts is opt-in (Settings › Listen and Watch).
  const live = useSettingsStore((s) => s.liveBroadcasts);
  const all = useChannels();
  const channels = useMemo(() => all.filter((c) => !isPlaylist(c)), [all]);
  const playlists = useMemo(() => all.filter((c) => isPlaylist(c)), [all]);
  const waiting = useWatchNew((s) => s.entries);
  const counts: Partial<Record<WatchViewName, number>> = { new: summary?.watch.new, later: summary?.watch.watch_later };
  const perChannel = useMemo(() => countByFeed(waiting), [waiting]);

  useEffect(() => {
    if (!useWatchNew.getState().loaded) void useWatchNew.getState().load();
  }, []);

  return (
    <PaneFrame
      title="Watch"
      action={actions ? { label: 'Add a channel or playlist', onClick: () => actions.onAddFeed(undefined, 'link') } : undefined}
      footer={<PaneRow label="Manage channels" icon="managefeeds" current={view.name === 'channel' && view.feedId == null} onClick={() => setView({ name: 'channel' })} />}
    >
      <PaneSection title="Watch">
        {ROWS.filter((row) => live || row.id !== 'tv').map((row) => (
          <PaneRow key={row.id} label={row.label} icon={row.icon} count={counts[row.id]} current={view.name === row.id || (row.id === 'tv' && view.name === 'tvplay')} onClick={() => setView({ name: row.id })} />
        ))}
      </PaneSection>
      <PaneSection title="Channels" note={channels.length ? String(channels.length) : undefined}>
        {channels.length === 0 ? <p className="lh-pane-note">No channels yet.</p> : null}
        {channels.map((channel) => (
          <PaneRow
            key={channel.id}
            label={channel.title}
            icon={<ChannelAvatar artwork={channel.artwork_url} feedId={channel.id} size={20} />}
            className={perChannel[channel.id] ? 'wt-hasnew' : undefined}
            current={view.name === 'channel' && view.feedId === channel.id}
            onClick={() => setView({ name: 'channel', feedId: channel.id })}
            title={perChannel[channel.id] ? `${perChannel[channel.id]} new` : undefined}
          />
        ))}
      </PaneSection>
      {playlists.length > 0 ? (
        <PaneSection title="Playlists" note={String(playlists.length)}>
          {playlists.map((list) => (
            <PaneRow
              key={list.id}
              label={list.title}
              icon="upnext"
              className={perChannel[list.id] ? 'wt-hasnew' : undefined}
              current={view.name === 'channel' && view.feedId === list.id}
              onClick={() => setView({ name: 'channel', feedId: list.id })}
              title={perChannel[list.id] ? `${perChannel[list.id]} new` : undefined}
            />
          ))}
        </PaneSection>
      ) : null}
    </PaneFrame>
  );
}
