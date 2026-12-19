/**
 * @file playlist.test.ts
 * @description Playlist rules: telling playlists from channels, the feed's order, and the owner.
 */
import { describe, expect, it } from 'vitest';
import type { Entry } from '@/types/api';
import { isPlaylist, playlistIdOf, playlistOrder, playlistOwner } from './playlist';

const e = (id: string, over: Partial<Entry> = {}) => ({ id, published_at: '2026-01-01T00:00:00Z', ...over }) as Entry;

describe('playlists', () => {
  it('knows a playlist feed from a channel feed', () => {
    expect(isPlaylist({ feed_url: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PL123' })).toBe(true);
    expect(playlistIdOf({ feed_url: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PL123' })).toBe('PL123');
    expect(isPlaylist({ feed_url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC1' })).toBe(false);
    expect(isPlaylist(undefined)).toBe(false);
  });
  it('orders by place, then oldest first', () => {
    const list = [e('c', { media_meta: { pos: 3 } }), e('x', { published_at: '2026-02-01T00:00:00Z' }), e('a', { media_meta: { pos: 1 } }), e('w', { published_at: '2026-01-02T00:00:00Z' })];
    expect(playlistOrder(list).map((v) => v.id)).toEqual(['a', 'c', 'w', 'x']);
  });
  it('names the author most videos share', () => {
    expect(playlistOwner([{ author: 'A' }, { author: 'B' }, { author: 'B' }, { author: '' }])).toBe('B');
    expect(playlistOwner([])).toBe('');
  });
});
