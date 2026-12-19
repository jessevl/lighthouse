/**
 * @file VideoTile.tsx
 * @description One video in New and on a channel page: a 16:9 picture with its length (when known), a watched-progress bar, the channel avatar, a calm title (the original in the tooltip), and quiet notes on one line: the channel, when, time left; the sponsor time we will skip sits on the picture as a chip (asked for lazily once the tile is on screen). On hover or focus the picture lifts and two icon buttons show in its corner, Watch later and Skip. A third button opens Not interested and Fewer like this (the word rule of the feeds round, for a channel or all channels). A watched video says so on its picture. Keys on a focused tile: L (Watch later), S (Skip), N (Not interested), F (Fewer like this), Enter (open), arrows move between tiles.
 * Used by: NewGrid, ChannelPage.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { watchProgress } from '@/lib/youtube/progress';
import { useMenusStore } from '@/stores/menus';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { PhoneSheet, SheetRow } from '@/components/shell/mobile/PhoneSheet';
import { usePhoneShell } from '@/components/shell/usePhoneShell';
import { agoText, clock, sponsorNote, timeLeft } from '@/lib/youtube/format';
import { getChannelRules, getSegments, sponsorSeconds } from '@/lib/youtube/sponsor';
import { videoIdOf } from '@/lib/youtube/engine';
import { useSettingsStore } from '@/stores/settings';
import { useChannels } from '@/stores/feeds';
import type { Entry } from '@/types/api';
import { followedChannelOf, useChannelAvatar } from '@/lib/youtube/channel-avatar';
import { isPlaylist } from '@/lib/youtube/playlist';
import { ChannelAvatar, Thumb } from './Thumb';
import { useShownTitle } from './useCalm';


/** True once the element has been on screen. */
function useSeen(ref: React.RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (seen || !el) return;
    const io = new IntersectionObserver(
      (items) => {
        if (items.some((i) => i.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: '120px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, seen]);
  return seen;
}

/** "N min sponsor, skipped" for a visible tile, or '' (nothing to skip, channel opted out, unknown). */
function useSponsorNote(entry: Entry, seen: boolean): string {
  const categories = useSettingsStore((s) => s.sponsorCategories);
  const [note, setNote] = useState('');
  const videoId = videoIdOf(entry);
  useEffect(() => {
    if (!seen || !videoId) return;
    let alive = true;
    void getChannelRules(entry.feed_id).then(async (rules) => {
      if (!rules.skip_sponsors) return;
      const segments = await getSegments(videoId, categories);
      if (alive) setNote(sponsorNote(sponsorSeconds(segments)));
    });
    return () => {
      alive = false;
    };
  }, [seen, videoId, entry.feed_id, categories]);
  return note;
}

interface VideoTileProps {
  entry: Entry;
  mode?: 'grid' | 'list';
  onOpen: (entry: Entry) => void;
  onLater?: (entry: Entry) => void;
  onSkip?: (entry: Entry) => void;
  /** Not interested: leaves the video out, with Undo (the same state as Skip, said the way a person says it). */
  onNotInterested?: (entry: Entry) => void;
  /** Arrow keys: move focus `delta` tiles along (±1 sideways, ±3 vertically). */
  onMove?: (entry: Entry, delta: number) => void;
  /** On a channel's own page the channel goes without saying. */
  hideChannel?: boolean;
}

export function VideoTile({ entry, mode = 'grid', onOpen, onLater, onSkip, onNotInterested, onMove, hideChannel }: VideoTileProps) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSeen(ref);
  const sponsor = useSponsorNote(entry, seen);
  const title = useShownTitle(entry.title);
  const channels = useChannels();
  const feed = channels.find((c) => c.id === entry.feed_id);
  // A video in a followed playlist comes from its own channel: that channel's name and picture, not the playlist's.
  const inPlaylist = isPlaylist(feed);
  const maker = inPlaylist ? followedChannelOf(channels, entry.media_meta?.channel_id, entry.author) : undefined;
  const fetched = useChannelAvatar(entry.media_meta?.channel_id, !inPlaylist || !!maker?.artwork_url);
  const channelName = inPlaylist ? entry.author || entry.feed?.title || feed?.title || '' : entry.feed?.title ?? feed?.title ?? '';
  const wp = watchProgress(entry);
  const fraction = wp.fraction;
  const started = wp.state === 'started';
  const watched = wp.state === 'watched';
  const left = started && entry.duration ? timeLeft(entry.duration, entry.duration * fraction) : '';
  const phone = usePhoneShell();
  const moreRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; opener: HTMLButtonElement | null } | null>(null);
  const openMore = () => {
    const r = moreRef.current?.getBoundingClientRect();
    setMenu({ x: r ? Math.max(8, r.right - 284) : 200, y: r ? r.bottom + 6 : 200, opener: moreRef.current });
  };
  const fewer = () => useMenusStore.getState().requestMute({ title: entry.title, feedId: entry.feed_id, scope: 'feed', videos: true });
  const moreNodes: MenuNode[] = [
    ...(onNotInterested ? ([{ type: 'item', id: 'not-interested', label: 'Not interested', hint: 'Leaves this video out of New', icon: <LineIcon name="hide" size={16} />, onSelect: () => onNotInterested(entry) }] as MenuNode[]) : []),
    { type: 'item', id: 'fewer', label: 'Fewer like this', hint: 'Mute a title word, here or everywhere', icon: <LineIcon name="fewer" size={16} />, onSelect: fewer },
  ];
  const when = agoText(entry.published_at);
  // The sponsor note sits on the picture as a chip, so the line under the title stays one line.
  const notes = [hideChannel ? '' : channelName, when, left].filter(Boolean);
  const tip = title.original ? `${title.text}\nOriginal title: ${title.original}` : entry.title;

  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === 'l' && onLater) onLater(entry);
    else if (key === 's' && onSkip) onSkip(entry);
    else if (key === 'n' && onNotInterested) onNotInterested(entry);
    else if (key === 'f' && onSkip) fewer();
    else if (e.key === 'ArrowRight') onMove?.(entry, 1);
    else if (e.key === 'ArrowLeft') onMove?.(entry, -1);
    else if (e.key === 'ArrowDown') onMove?.(entry, mode === 'list' ? 1 : 3);
    else if (e.key === 'ArrowUp') onMove?.(entry, mode === 'list' ? -1 : -3);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div ref={ref} className="wt-tile" data-mode={mode} data-testid="watch-tile" data-entry-id={entry.id} data-started={started || undefined} data-watched={watched || undefined} onKeyDown={onKey}>
      <button type="button" className="wt-open" onClick={() => onOpen(entry)} aria-label={`${title.text}, ${channelName}`} title={tip}>
        <span className="wt-th">
          <Thumb src={entry.image_url} seed={entry.feed_id} entryId={entry.id} />
          {entry.duration ? <span className="wt-dur">{clock(entry.duration)}</span> : null}
          {sponsor ? <span className="wt-sponsor">{sponsor}</span> : null}
          {watched ? (
            <span className="wt-seen" data-testid="tile-watched">
              <LineIcon name="check" size={12} /> Watched
            </span>
          ) : null}
          {started ? (
            <span className="wt-prog" aria-hidden="true">
              <b style={{ width: `${Math.round(fraction * 100)}%` }} />
            </span>
          ) : null}
        </span>
        <span className="wt-text">
          {hideChannel || mode === 'list' ? null : inPlaylist ? (
            <ChannelAvatar artwork={maker?.artwork_url || fetched} feedId={maker?.id ?? entry.media_meta?.channel_id ?? entry.feed_id} own={!!maker?.artwork_url} size={30} name={channelName} />
          ) : (
            <ChannelAvatar artwork={feed?.artwork_url} feedId={entry.feed_id} size={30} />
          )}
          <span className="wt-text-main">
            <span className="wt-title">{title.text}</span>
            <span className="wt-meta">
              {notes.map((n, i) => (
                <span key={n} className={i === 0 && !hideChannel ? 'wt-chan' : 'wt-note'}>
                  {i > 0 ? <span aria-hidden="true">· </span> : null}
                  {n}
                </span>
              ))}
            </span>
          </span>
        </span>
      </button>
      {onLater || onSkip || onNotInterested ? (
        <span className="wt-acts">
          {onLater ? (
            <button type="button" className="wt-act" onClick={() => onLater(entry)} aria-label="Watch later (L)" title="Watch later (L)" data-testid="tile-later">
              <LineIcon name="upnext" size={16} />
            </button>
          ) : null}
          {onSkip ? (
            <button type="button" className="wt-act" onClick={() => onSkip(entry)} aria-label="Skip (S)" title="Skip (S)" data-testid="tile-skip">
              <LineIcon name="close" size={15} />
            </button>
          ) : null}
          {onSkip ? (
            <button ref={moreRef} type="button" className="wt-act" onClick={openMore} aria-label="Not interested or fewer like this (N, F)" aria-haspopup="menu" title="Not interested (N), Fewer like this (F)" data-testid="tile-more">
              <LineIcon name="hide" size={16} />
            </button>
          ) : null}
        </span>
      ) : null}
      {menu && !phone ? <Menu nodes={moreNodes} ariaLabel="Not interested" x={menu.x} y={menu.y} onClose={() => setMenu(null)} restoreFocus={menu.opener} toggleAnchor={menu.opener} /> : null}
      {phone ? (
        <PhoneSheet open={!!menu} onClose={() => setMenu(null)} label="Not interested">
          <div className="lh-lis">
            {moreNodes.map((node) =>
              node.type === 'item' ? (
                <SheetRow
                  key={node.id}
                  icon={node.icon}
                  label={node.label}
                  onClick={() => {
                    setMenu(null);
                    node.onSelect?.();
                  }}
                />
              ) : null,
            )}
          </div>
        </PhoneSheet>
      ) : null}
    </div>
  );
}
