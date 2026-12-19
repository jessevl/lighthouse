/**
 * @file channel-avatar.ts
 * @description Who published a video in a followed playlist: its name (the entry's author) and the channel's picture. The picture is the followed channel's own (matched by the video's channel id, else by name), else the server's lookup by channel id (kept for the session), else nothing, and the tile draws the channel's initial. Pure matching plus one cached lookup.
 * Used by: components/watch/VideoTile.
 */
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import type { Feed } from '@/types/api';
import { channelIdOfFeedUrl } from './follow';

/** The followed channel that published the video: by channel id, else by exact name. */
export function followedChannelOf(channels: Pick<Feed, 'id' | 'title' | 'feed_url' | 'artwork_url'>[], channelId: string | undefined, name: string | undefined): Pick<Feed, 'id' | 'title' | 'feed_url' | 'artwork_url'> | undefined {
  const channelsOnly = channels.filter((c) => channelIdOfFeedUrl(c.feed_url));
  if (channelId) {
    const byId = channelsOnly.find((c) => channelIdOfFeedUrl(c.feed_url) === channelId);
    if (byId) return byId;
  }
  const n = name?.trim().toLowerCase();
  return n ? channelsOnly.find((c) => c.title.trim().toLowerCase() === n) : undefined;
}

const looked = new Map<string, Promise<string>>();

function lookup(channelId: string): Promise<string> {
  let p = looked.get(channelId);
  if (!p) {
    p = api.getYouTubeAvatar(channelId).then(
      (r) => r.avatar || '',
      () => '',
    );
    looked.set(channelId, p);
  }
  return p;
}

/** The server's picture for a channel id; '' until known, and while `skip` is set (the picture is already at hand). */
export function useChannelAvatar(channelId: string | undefined, skip: boolean): string {
  const [got, setGot] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!channelId || skip) return;
    let alive = true;
    void lookup(channelId).then((url) => {
      if (alive) setGot({ id: channelId, url });
    });
    return () => {
      alive = false;
    };
  }, [channelId, skip]);
  return got && got.id === channelId ? got.url : '';
}
