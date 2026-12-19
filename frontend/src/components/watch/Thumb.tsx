/**
 * @file Thumb.tsx
 * @description A video's picture and a channel's avatar. The picture is the entry's image; without one (or when it fails to load) a hue-filled tile with the Watch glyph stands in. Avatars use the channel's artwork, else its hue.
 * Used by: VideoTile, VideoPage, the queue rows, the pane.
 */
/* eslint-disable react-refresh/only-export-components -- channelUrl is the channel avatar's link rule, kept beside it */
import { hashId } from '@/lib/id-hash';
import { useState } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { ArtImg } from '@/components/ui/ArtImg';
import { HUE_NAMES, hueVar } from '@frameer/lib/hues';

const hueOf = (seed: string) => HUE_NAMES[hashId(seed) % HUE_NAMES.length];

/** `entryId` (the story whose picture it is) lets the server resize it; a picture that is not a story's stays as it is. */
export function Thumb({ src, seed, className, entryId, px = 360 }: { src?: string; seed: string; className?: string; entryId?: string; px?: number }) {
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    return <ArtImg className={className ?? 'wt-img'} src={src} kind={entryId ? 'entry' : undefined} id={entryId} px={px} hue={seed} loading="lazy" draggable={false} onError={() => setFailed(true)} />;
  }
  return (
    <span className={`${className ?? 'wt-img'} wt-fallback`} style={{ background: hueVar(hueOf(seed), 'fill'), color: hueVar(hueOf(seed), 'ink') }} aria-hidden="true">
      <LineIcon name="watch" size={26} />
    </span>
  );
}

/** A playlist's mark where a channel has its avatar: its hue with the queue glyph. */
export function PlaylistMark({ feedId, size = 20 }: { feedId: string; size?: number }) {
  return (
    <span className="wt-avatar wt-plmark" style={{ width: size, height: size, background: hueVar(hueOf(feedId), 'fill'), color: hueVar(hueOf(feedId), 'ink') }} aria-hidden="true">
      <LineIcon name="upnext" size={Math.round(size * 0.5)} inherit />
    </span>
  );
}

/** A playlist's own picture, 16:9 in a rounded frame; its mark while the picture is missing or fails. */
export function PlaylistPicture({ artwork, feedId, height = 20 }: { artwork?: string; feedId: string; height?: number }) {
  const [failed, setFailed] = useState(false);
  if (!artwork || failed) return <PlaylistMark feedId={feedId} size={height} />;
  return <ArtImg className="wt-plpic" style={{ height, width: Math.round((height * 16) / 9) }} src={artwork} kind="feed" id={feedId} px={Math.round((height * 16) / 9)} width={Math.round((height * 16) / 9)} height={height} hue={feedId} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

/** `own` is false for a channel that is not one of the user's feeds (a search result): its picture is not resized. */
export function ChannelAvatar({ artwork, feedId, size = 20, own = true, name }: { artwork?: string; feedId: string; size?: number; own?: boolean; name?: string }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size };
  if (artwork && !failed) {
    return <ArtImg className="wt-avatar" style={style} src={artwork} kind={own ? 'feed' : undefined} id={feedId} px={size} width={size} height={size} hue={feedId} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
  }
  // A channel whose picture is not known draws its initial on its hue, not an empty disc.
  const initial = name?.trim() ? Array.from(name.trim())[0].toUpperCase() : '';
  if (initial) {
    return (
      <span className="wt-avatar wt-initial" style={{ ...style, background: hueVar(hueOf(name ?? feedId), 'fill'), color: hueVar(hueOf(name ?? feedId), 'ink'), fontSize: Math.round(size * 0.46) }} aria-hidden="true">
        {initial}
      </span>
    );
  }
  return <span className="wt-avatar" style={{ ...style, background: hueVar(hueOf(feedId), 'stroke') }} aria-hidden="true" />;
}

/** The channel's own page on YouTube: from the feed address's channel id (a channel feed's site_url is the feed itself), else its site. */
export function channelUrl(feed: { feed_url?: string; site_url?: string } | null | undefined): string | null {
  if (!feed) return null;
  try {
    const id = feed.feed_url ? new URL(feed.feed_url).searchParams.get('channel_id') : null;
    if (id) return `https://www.youtube.com/channel/${encodeURIComponent(id)}`;
    const list = feed.feed_url ? new URL(feed.feed_url).searchParams.get('playlist_id') : null;
    if (list) return `https://www.youtube.com/playlist?list=${encodeURIComponent(list)}`;
  } catch {
    /* not a URL */
  }
  return feed.site_url && !/\/feeds\/videos\.xml/i.test(feed.site_url) ? feed.site_url : null;
}
