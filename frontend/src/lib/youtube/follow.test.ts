/**
 * @file follow.test.ts
 * @description The channel feed address round trip used by Follow.
 */
import { describe, expect, it } from 'vitest';
import { channelFeedUrl, channelIdOfFeedUrl } from './follow';

describe('channel feed address', () => {
  it('round-trips a channel id and ignores playlists', () => {
    expect(channelIdOfFeedUrl(channelFeedUrl('UCabc'))).toBe('UCabc');
    expect(channelIdOfFeedUrl('https://www.youtube.com/feeds/videos.xml?playlist_id=PL1')).toBeNull();
    expect(channelIdOfFeedUrl(undefined)).toBeNull();
  });
});
