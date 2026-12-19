import { describe, expect, it } from 'vitest';
import { followedChannelOf } from './channel-avatar';

const ch = (id: string, title: string, cid: string) => ({ id, title, feed_url: `https://www.youtube.com/feeds/videos.xml?channel_id=${cid}`, artwork_url: 'a' });
const pl = { id: 'p', title: 'Essence', feed_url: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PL1', artwork_url: '' };

describe('followedChannelOf', () => {
  const list = [ch('1', 'Chalk and String', 'UCa'), ch('2', 'Paper Planets', 'UCb'), pl];
  it('matches by the video channel id first', () => {
    expect(followedChannelOf(list, 'UCb', 'Chalk and String')?.id).toBe('2');
  });
  it('falls back to the exact name, ignoring case', () => {
    expect(followedChannelOf(list, undefined, 'chalk and string')?.id).toBe('1');
  });
  it('never returns a playlist and finds nothing for a stranger', () => {
    expect(followedChannelOf(list, undefined, 'Essence')).toBeUndefined();
    expect(followedChannelOf(list, 'UCz', 'Someone')).toBeUndefined();
  });
});
