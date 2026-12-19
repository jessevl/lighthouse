import { describe, expect, it } from 'vitest';
import type { Entry, QueueItem } from '@/types/api';
import { continueFromNew, endingFor, frontFirst, nextToPlay, playNextOrder } from './flow';

const row = (id: string, kind: QueueItem['kind'] = 'episode', entry: string | null = id): QueueItem => ({
  id,
  queue: 'up_next',
  kind,
  entry_id: entry,
  ref: '',
  title: `Item ${id}`,
  position: Number(id),
  added_at: 0,
  entry: null,
});

describe('what plays after an item ends', () => {
  it('is the first item that is not the one that ended', () => {
    const queue = [row('1'), row('2'), row('3')];
    expect(nextToPlay(queue, row('1'))?.id).toBe('2');
    expect(nextToPlay([row('1')], row('1'))).toBeNull();
    expect(nextToPlay([], null)).toBeNull();
    expect(nextToPlay(queue, null)?.id).toBe('1');
  });

  it('knows an entry by kind and id', () => {
    const queue = [row('1'), row('2', 'story', '9'), row('3', 'episode', '9')];
    expect(nextToPlay(queue, row('1'))?.id).toBe('2');
    expect(nextToPlay(queue, row('2', 'story', '9'))?.id).toBe('1');
    expect(nextToPlay([row('2', 'story', '9'), row('3', 'episode', '9')], row('2', 'story', '9'))?.id).toBe('3');
  });
});

describe('what an ending does', () => {
  it('an episode or a video is set to played; a story is marked read and leaves', () => {
    expect(endingFor('episode')).toEqual({ type: 'state', state: 'played' });
    expect(endingFor('video')).toEqual({ type: 'state', state: 'played' });
    expect(endingFor('story')).toEqual({ type: 'remove', markRead: true });
  });

  it('a row played from the middle goes to the front', () => {
    expect(frontFirst([row('1'), row('2'), row('3')], '3')).toEqual(['3', '1', '2']);
  });
});

const ep = (id: string, audio = true, state: Entry['media_state'] = 'new') => ({ id, media_state: state, enclosures: audio ? [{ id: 1, url: 'https://x.example/a.mp3', mime_type: 'audio/mpeg' }] : [] }) as unknown as Entry;

describe('when Up next ends and the setting is "Continue with New"', () => {
  it('plays the newest episode in New that has audio', () => {
    expect(continueFromNew([ep('a', false), ep('b'), ep('c')], null)?.id).toBe('b');
  });
  it('skips the episode that just ended and one that is not new any more', () => {
    expect(continueFromNew([ep('a'), ep('b', true, 'queued' as Entry['media_state']), ep('c')], 'a')?.id).toBe('c');
  });
  it('stops when New has nothing to play', () => {
    expect(continueFromNew([], null)).toBeNull();
    expect(continueFromNew([ep('a', false)], null)).toBeNull();
  });
});

describe('play next for a row already in Up next', () => {
  const q = [row('1'), row('2'), row('3'), row('4')];
  it('moves it right after the first item', () => {
    expect(playNextOrder(q, '4')).toEqual(['1', '4', '2', '3']);
    expect(playNextOrder(q, '2')).toEqual(['1', '2', '3', '4']);
  });
  it('leaves the first item where it is', () => {
    expect(playNextOrder(q, '1')).toEqual(['1', '2', '3', '4']);
  });
});
