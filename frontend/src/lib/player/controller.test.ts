import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry, FeedMediaRules } from '@/types/api';

vi.mock('@/api/client', () => ({
  api: {
    getQueue: vi.fn(async () => []),
    addToQueue: vi.fn(),
    reorderQueue: vi.fn(async () => undefined),
    removeFromQueue: vi.fn(async () => undefined),
    setMediaState: vi.fn(async () => undefined),
    getMediaSummary: vi.fn(async () => ({ listen: { new: 0, up_next: 0 }, watch: { new: 0, watch_later: 0, left_out: { shorts: 0, live: 0 } }, last_sweep: null })),
    putEntryProgress: vi.fn(async () => undefined),
    getFeedMedia: vi.fn(async () => {
      throw new Error('offline');
    }),
    updateFeedMedia: vi.fn(),
    getEntryChapters: vi.fn(async () => []),
    getEntry: vi.fn(async () => {
      throw new Error('offline');
    }),
  },
}));

import { api } from '@/api/client';
import { useEntriesStore } from '@/stores/entries';
import { useMediaStore } from '@/stores/media';
import { claimVideo, enqueue, playNow, registerEngine, report, seekTo, setSleep, togglePlay } from './api';
import { bootPlayer, handleEnded, resetController, restoreLast, RESTORE_WITHIN_MS } from './controller';
import { resetLocalCache, writeLocal } from './local';
import { resetRulesCache, setCachedRules } from './showRules';
import { usePlayerStore } from './store';
import type { PlayerKind } from './types';

const fake = (kind: PlayerKind) => ({ kind, load: vi.fn(), play: vi.fn(), pause: vi.fn(), seek: vi.fn(), setRate: vi.fn(), stop: vi.fn() });
type Fake = ReturnType<typeof fake>;

const ep = (id: string, patch: Partial<Entry> = {}): Entry =>
  ({ id, feed_id: '1', title: `Episode ${id}`, content: '', duration: 3000, progress: null, enclosures: [{ id: String(Number(id) * 10), url: 'https://x/a.mp3', mime_type: 'audio/mpeg' }], media_meta: {}, ...patch }) as unknown as Entry;

const rules = (patch: Partial<FeedMediaRules> = {}): FeedMediaRules => ({ arrival: 'new', play_order: 'newest', speed: 1, skip_intro: 0, skip_outro: 0, keep_downloads: 'queue', skip_sponsors: false, allow_shorts: false, position: 1, ...patch });

let seq = 0;
let episode: Fake;
let story: Fake;
let offs: (() => void)[] = [];
let stopBoot: () => void;

beforeEach(() => {
  vi.clearAllMocks();
  seq = 0;
  localStorage.clear();
  resetLocalCache();
  resetRulesCache();
  resetController();
  useMediaStore.setState({ upNext: [], watchLater: [] });
  vi.mocked(api.addToQueue).mockImplementation(async (b) => ({ id: String(++seq + 100), queue: b.queue, kind: b.kind, entry_id: b.entry_id ?? null, ref: b.ref ?? '', title: b.title ?? '', position: 1, added_at: 0, entry: null }));
  episode = fake('episode');
  story = fake('story');
  offs = [registerEngine(episode), registerEngine(story)];
  stopBoot = bootPlayer();
});

afterEach(() => {
  stopBoot();
  offs.forEach((off) => off());
  vi.useRealTimers();
});

const state = () => usePlayerStore.getState();
const playedIds = () => vi.mocked(api.setMediaState).mock.calls.map((c) => [c[0], c[1]]);

describe('starting', () => {
  it('playNow puts the episode first in Up next, loads it and plays', () => {
    enqueue('episode', ep('2'), 'last');
    playNow('episode', ep('1'));
    expect(useMediaStore.getState().upNext.map((i) => i.entry_id)).toEqual(['1', '2']);
    expect(state().item?.entry_id).toBe('1');
    expect(episode.load).toHaveBeenCalledTimes(1);
    expect(episode.load.mock.calls[0][2]).toBe(0);
    expect(episode.play).toHaveBeenCalledTimes(1);
  });

  it('starting one kind stops the others', () => {
    playNow('episode', ep('1'));
    playNow('story', ep('5', { feed_id: '2' }));
    expect(episode.stop).toHaveBeenCalled();
    expect(story.load).toHaveBeenCalledTimes(1);
    expect(state().kind).toBe('story');
  });

  it('a video that starts by itself takes the player: the episode stops and the video is what is loaded', () => {
    const video = fake('video');
    offs.push(registerEngine(video));
    playNow('episode', ep('1'));
    expect(claimVideo(ep('7', { feed_id: '3' }))).toBe(true);
    expect(episode.stop).toHaveBeenCalled();
    expect(state().kind).toBe('video');
    expect(state().item?.entry_id).toBe('7');
    expect(useMediaStore.getState().watchLater[0]?.entry_id).toBe('7');
    // Once it is the loaded video, claiming again changes nothing.
    expect(claimVideo(ep('7', { feed_id: '3' }))).toBe(false);
    expect(video.load).toHaveBeenCalledTimes(1);
  });

  it('pressing play on the loaded episode toggles it instead of starting over', () => {
    playNow('episode', ep('1'));
    report({ position: 3, duration: 3000, playing: true, ended: false }, 'episode');
    playNow('episode', ep('1'));
    expect(episode.load).toHaveBeenCalledTimes(1);
    expect(episode.pause).toHaveBeenCalledTimes(1);
  });

  it('applies the show rules: the speed, and the intro skipped on a fresh start', () => {
    setCachedRules('1', rules({ speed: 1.25, skip_intro: 45 }));
    playNow('episode', ep('1'));
    expect(episode.load.mock.calls[0][2]).toBe(45);
    expect(episode.setRate).toHaveBeenCalledWith(1.25);
    expect(state().rate).toBe(1.25);
  });

  it('resumes from the newest position and does not skip the intro of an episode already begun', () => {
    setCachedRules('1', rules({ skip_intro: 45 }));
    playNow('episode', ep('1', { progress: { seconds: 900, fraction: 0.3, duration: 3000, updated_at: 5 } }));
    expect(episode.load.mock.calls[0][2]).toBe(900);
  });
});

describe('the end of an item', () => {
  it('sets the episode played (which takes its row out) and plays the next one', () => {
    playNow('episode', ep('1'));
    enqueue('episode', ep('2'), 'last');
    report({ position: 3000, duration: 3000, playing: false, ended: true }, 'episode');
    expect(playedIds()).toContainEqual(['1', 'played']);
    expect(useMediaStore.getState().upNext.map((i) => i.entry_id)).toEqual(['2']);
    expect(state().item?.entry_id).toBe('2');
    expect(episode.load).toHaveBeenCalledTimes(2);
    expect(episode.play).toHaveBeenCalledTimes(2);
  });

  it('stops at the end of the queue', () => {
    playNow('episode', ep('1'));
    report({ position: 3000, duration: 3000, playing: false, ended: true }, 'episode');
    expect(state().item).toBeNull();
    expect(state().playing).toBe(false);
    expect(episode.stop).toHaveBeenCalled();
    expect(useMediaStore.getState().upNext).toEqual([]);
  });

  it('handles an ending once, however many times the engine says it', () => {
    playNow('episode', ep('1'));
    enqueue('episode', ep('2'), 'last');
    const end = { position: 3000, duration: 3000, playing: false, ended: true };
    report(end, 'episode');
    report(end, 'episode');
    expect(playedIds().filter(([id]) => id === '1')).toHaveLength(1);
  });

  it('treats duration minus skip_outro as the end', () => {
    setCachedRules('1', rules({ skip_outro: 60 }));
    playNow('episode', ep('1'));
    enqueue('episode', ep('2'), 'last');
    report({ position: 2000, duration: 3000, playing: true, ended: false }, 'episode');
    expect(state().item?.entry_id).toBe('1');
    report({ position: 2945, duration: 3000, playing: true, ended: false }, 'episode');
    expect(playedIds()).toContainEqual(['1', 'played']);
    expect(state().item?.entry_id).toBe('2');
  });

  it('"End of episode" lets the next one wait, loaded, instead of playing', () => {
    playNow('episode', ep('1'));
    enqueue('episode', ep('2'), 'last');
    setSleep('end');
    report({ position: 3000, duration: 3000, playing: false, ended: true }, 'episode');
    expect(state().item?.entry_id).toBe('2');
    expect(episode.load).toHaveBeenCalledTimes(2);
    expect(episode.play).toHaveBeenCalledTimes(1);
    expect(state().sleep).toBeNull();
  });

  it('a story that ends is marked read and leaves Up next', () => {
    const markAsRead = vi.fn(async () => undefined);
    useEntriesStore.setState({ markAsRead });
    playNow('story', ep('5', { feed_id: '2' }));
    expect(useMediaStore.getState().upNext).toHaveLength(1);
    handleEnded();
    expect(markAsRead).toHaveBeenCalledWith('5');
    expect(useMediaStore.getState().upNext).toEqual([]);
    expect(state().item).toBeNull();
  });
});

describe('positions', () => {
  it('are saved about every 15 seconds while playing, and on pause and seek', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-28T10:00:00Z'));
    playNow('episode', ep('1'));
    report({ position: 5, duration: 3000, playing: true, ended: false }, 'episode');
    expect(api.putEntryProgress).not.toHaveBeenCalled();
    vi.setSystemTime(new Date('2026-10-28T10:00:16Z'));
    report({ position: 21, duration: 3000, playing: true, ended: false }, 'episode');
    expect(api.putEntryProgress).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.putEntryProgress).mock.calls[0][1]).toMatchObject({ seconds: 21, duration: 3000 });
    report({ position: 22, duration: 3000, playing: false, ended: false }, 'episode');
    expect(api.putEntryProgress).toHaveBeenCalledTimes(2);
    seekTo(400);
    expect(api.putEntryProgress).toHaveBeenCalledTimes(3);
    expect(vi.mocked(api.putEntryProgress).mock.calls[2][1]).toMatchObject({ seconds: 400 });
  });

  it('a report from an engine that is not the current one is ignored', () => {
    playNow('episode', ep('1'));
    report({ position: 99, duration: 3000, playing: true, ended: false }, 'story');
    expect(state().position).toBe(0);
  });
});

describe('after a reload', () => {
  it('brings the last item back paused, and play starts it where it stopped', () => {
    playNow('episode', ep('1'));
    report({ position: 1200, duration: 3000, playing: true, ended: false }, 'episode');
    report({ position: 1200, duration: 3000, playing: false, ended: false }, 'episode'); // pause keeps it
    resetController();
    expect(state().item).toBeNull();
    restoreLast();
    expect(state().item?.entry_id).toBe('1');
    expect(state().playing).toBe(false);
    expect(state().position).toBe(1200);
    episode.load.mockClear();
    episode.play.mockClear();
    togglePlay();
    expect(episode.load.mock.calls[0][2]).toBe(1200);
    expect(episode.play).toHaveBeenCalledTimes(1);
  });

  it('does not bring back an item last played more than 12 hours ago: the band waits for the next play', () => {
    playNow('episode', ep('1'));
    report({ position: 1200, duration: 3000, playing: true, ended: false }, 'episode');
    report({ position: 1200, duration: 3000, playing: false, ended: false }, 'episode');
    resetController();
    restoreLast(Date.now() + RESTORE_WITHIN_MS + 60_000);
    expect(state().item).toBeNull();
    restoreLast(Date.now() + RESTORE_WITHIN_MS - 60_000);
    expect(state().item?.entry_id).toBe('1');
  });

  it('is idle while Up next only waits: nothing is loaded until something plays', () => {
    enqueue('episode', ep('2'), 'last');
    expect(useMediaStore.getState().upNext).toHaveLength(1);
    expect(state().item).toBeNull();
  });

  it('keeps nothing when nothing was ever loaded', () => {
    writeLocal({ last: null });
    restoreLast();
    expect(state().item).toBeNull();
  });

  it('does not bring back an item of a kind it does not play', () => {
    const old = { id: '9', queue: 'up_next', kind: 'today', entry_id: null, ref: '', title: "Today's edition", position: 1, added_at: 0, entry: null };
    writeLocal({ last: { item: old as never, position: 30, duration: 600, rate: 1, at: Date.now() } });
    restoreLast();
    expect(state().item).toBeNull();
  });
});
