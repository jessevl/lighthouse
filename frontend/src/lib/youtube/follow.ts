/**
 * @file follow.ts
 * @description Following a YouTube channel in one click, from a search result or the video page: the channel's feed address is created as a channel (a channel whose videos were opened before is followed in place, keeping them), the feeds list is refreshed and New is reloaded in the background.
 * Used by: WatchSearch, VideoPage.
 */
import { useFeedsStore } from '@/stores/feeds';

export const channelFeedUrl = (channelId: string): string => `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;

/** The channel id of a channel feed address, or null (a playlist or another feed). */
export function channelIdOfFeedUrl(feedUrl: string | undefined): string | null {
  if (!feedUrl) return null;
  try {
    return new URL(feedUrl).searchParams.get('channel_id');
  } catch {
    return null;
  }
}

/** Follows the channel; resolves with the new feed's id. */
export async function followChannel(channelId: string): Promise<string> {
  const res = await useFeedsStore.getState().createFeed({ feed_url: channelFeedUrl(channelId), kind: 'channel' });
  return (res as { feed_id?: string; id?: string }).feed_id ?? (res as { id?: string }).id ?? '';
}
