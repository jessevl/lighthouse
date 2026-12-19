import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry, QueueItem } from '@/types/api';
import { useVideoStore, IDLE_VIDEO } from '@/lib/youtube/store';
import { useMediaStore } from '@/stores/media';
import { EndCard } from './EndCard';
import { getOrigin, originLabel, rememberOrigin } from './origin';
import { shownTitle } from './useCalm';
import { secondsLeft } from './WatchLater';
import { watchedAt } from './WatchHistory';
import { phoneTabFor } from './WatchView';
import { VideoHost } from './VideoHost';
import { arrivalOf, countByFeed, newestFirst } from './watch-new';
import { compactCount } from './Comments';
import { stepSpeed } from './ChannelPage';
import { channelUrl } from './Thumb';

const entry = (over: Partial<Entry> = {}): Entry =>
  ({ id: '1', feed_id: '7', title: 'A title', url: 'https://www.youtube.com/watch?v=abc', published_at: '2026-10-27T10:00:00Z', created_at: '2026-10-27T10:00:00Z', content: '', enclosures: null, tags: [], media_meta: { video_id: 'abc' }, duration: 600, ...over }) as Entry;

const item = (id: string, e: Entry): QueueItem => ({ id, queue: 'watch_later', kind: 'video', entry_id: e.id, ref: '', title: e.title, position: Number(id), added_at: 0, entry: e });

describe('New helpers', () => {
  it('reads when a video arrived: arrived_at, else the publish date', () => {
    expect(arrivalOf(entry({ arrived_at: 5000 }))).toBe(5000);
    expect(arrivalOf(entry({ arrived_at: null }))).toBe(Date.parse('2026-10-27T10:00:00Z'));
  });
  it('sorts newest first and counts per channel', () => {
    const a = entry({ id: '1', feed_id: '1', arrived_at: 100 });
    const b = entry({ id: '2', feed_id: '2', arrived_at: 300 });
    const c = entry({ id: '3', feed_id: '1', arrived_at: 200 });
    expect([a, b, c].sort(newestFirst).map((e) => e.id)).toEqual(['2', '3', '1']);
    expect(countByFeed([a, b, c])).toEqual({ 1: 2, 2: 1 });
  });
});

describe('titles', () => {
  it('calms a title and keeps the original, or leaves it when calm titles are off', () => {
    expect(shownTitle('WOW THIS IS BIG!!!', true)).toEqual({ text: 'Wow this is big', original: 'WOW THIS IS BIG!!!' });
    expect(shownTitle('Plain', true)).toEqual({ text: 'Plain' });
    expect(shownTitle('WOW THIS IS BIG!!!', false)).toEqual({ text: 'WOW THIS IS BIG!!!' });
  });
});

describe('queue and history helpers', () => {
  it('adds up the time left in a queue', () => {
    const half = entry({ id: '1', duration: 1000, progress: { seconds: 500, fraction: 0.5, duration: 1000, updated_at: 1 } });
    const fresh = entry({ id: '2', duration: 600 });
    expect(secondsLeft([item('1', half), item('2', fresh)])).toBe(1100);
  });
  it('reads when a video was watched, in ms', () => {
    expect(watchedAt(entry({ progress: { seconds: 1, fraction: 1, duration: 1, updated_at: 1_700_000_000_000 } }))).toBe(1_700_000_000_000);
  });
  it('maps views to phone tabs', () => {
    expect(phoneTabFor('new')).toBe('new');
    expect(phoneTabFor('video')).toBe('new');
    expect(phoneTabFor('later')).toBe('later');
    expect(phoneTabFor('channel')).toBe('channels');
    expect(phoneTabFor('history')).toBe('channels');
  });
  it('remembers where a video was opened from, never the video page', () => {
    rememberOrigin({ name: 'later' });
    rememberOrigin({ name: 'video', entryId: '3' });
    expect(getOrigin()).toEqual({ name: 'later' });
    expect(originLabel({ name: 'later' })).toBe('Watch later');
    expect(originLabel({ name: 'channel', feedId: '1' }, 'Workbench')).toBe('Workbench');
    expect(originLabel({ name: 'new' })).toBe('New');
  });
});

describe('VideoHost', () => {
  beforeEach(() => useVideoStore.setState({ ...IDLE_VIDEO }));
  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
    useVideoStore.setState({ ...IDLE_VIDEO });
  });

  it('is hidden and takes no target while no video is loaded', () => {
    const { container } = render(<VideoHost />);
    const host = container.querySelector('[data-video-host]') as HTMLElement;
    expect(host).toBeTruthy();
    expect(host.getAttribute('data-target')).toBe('none');
    expect(host.hasAttribute('hidden')).toBe(true);
  });

  it('shows the layer once a video is loaded, and finds no slot in a page without one', async () => {
    const { container } = render(<VideoHost />);
    await act(async () => {
      useVideoStore.setState({ entry: entry(), videoId: 'abc' });
    });
    const host = container.querySelector('[data-video-host]') as HTMLElement;
    expect(host.hasAttribute('hidden')).toBe(false);
    expect(host.getAttribute('data-target')).toBe('none');
  });

  it('follows the stage slot over the band slot', async () => {
    const stage = document.createElement('div');
    stage.setAttribute('data-video-slot', 'stage');
    const band = document.createElement('div');
    band.setAttribute('data-video-slot', 'band');
    document.body.append(band, stage);
    const rect = (w: number, h: number) => () => ({ left: 10, top: 20, width: w, height: h, right: 10 + w, bottom: 20 + h, x: 10, y: 20, toJSON: () => ({}) }) as DOMRect;
    band.getBoundingClientRect = rect(120, 68);
    stage.getBoundingClientRect = rect(640, 360);
    const { container } = render(<VideoHost />);
    await act(async () => {
      useVideoStore.setState({ entry: entry(), videoId: 'abc' });
    });
    const host = container.querySelector('[data-video-host]') as HTMLElement;
    expect(host.getAttribute('data-target')).toBe('stage');
    expect(host.style.width).toBe('640px');
    expect(host.style.height).toBe('360px');
    // The band's box, not under the video, shows the picture instead.
    expect(band.hasAttribute('data-video-away')).toBe(true);
    // Our controls sit on the video over the stage.
    expect(container.querySelector('[data-testid="video-controls"]')).toBeTruthy();
    // The stage goes away: the layer moves to the band.
    stage.remove();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700));
    });
    expect(host.getAttribute('data-target')).toBe('band');
    expect(host.style.width).toBe('120px');
    expect(band.hasAttribute('data-video-away')).toBe(false);
    expect(container.querySelector('[data-testid="video-controls"]')).toBeNull();
  });

  it('lays the video over the floating window before the band', async () => {
    const float = document.createElement('div');
    float.setAttribute('data-video-slot', 'float');
    const band = document.createElement('div');
    band.setAttribute('data-video-slot', 'band');
    document.body.append(band, float);
    const rect = (w: number, h: number) => () => ({ left: 900, top: 600, width: w, height: h, right: 900 + w, bottom: 600 + h, x: 900, y: 600, toJSON: () => ({}) }) as DOMRect;
    band.getBoundingClientRect = rect(72, 40);
    float.getBoundingClientRect = rect(480, 270);
    const { container } = render(<VideoHost />);
    await act(async () => {
      useVideoStore.setState({ entry: entry(), videoId: 'abc' });
    });
    const host = container.querySelector('[data-video-host]') as HTMLElement;
    expect(host.getAttribute('data-target')).toBe('float');
    expect(host.style.width).toBe('480px');
    // The page's own controls stay on the page; the floating window draws its own.
    expect(container.querySelector('[data-testid="video-controls"]')).toBeNull();
    float.remove();
    band.remove();
  });

  it('puts the end card over a finished video on the stage', async () => {
    const stage = document.createElement('div');
    stage.setAttribute('data-video-slot', 'stage');
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 225, right: 400, bottom: 225, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    document.body.append(stage);
    const next = entry({ id: '2', title: 'How a heat shield is tested' });
    useMediaStore.setState({ watchLater: [item('1', next)] });
    render(<VideoHost />);
    await act(async () => {
      useVideoStore.setState({ entry: entry(), videoId: 'abc', ended: true });
    });
    expect(screen.getByTestId('end-card').textContent).toContain('How a heat shield is tested');
    expect(screen.getByText('Next in Watch later')).toBeTruthy();
    useMediaStore.setState({ watchLater: [] });
  });
});

describe('EndCard', () => {
  afterEach(() => {
    cleanup();
    useVideoStore.setState({ ...IDLE_VIDEO });
    useMediaStore.setState({ watchLater: [] });
  });
  it('says so when Watch later is finished', () => {
    useVideoStore.setState({ entry: entry(), videoId: 'abc', ended: true });
    useMediaStore.setState({ watchLater: [] });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<EndCard />);
    expect(screen.getByText('That was the last one in Watch later.')).toBeTruthy();
  });
});

describe('video helpers', () => {
  it('writes counts as YouTube does', () => {
    expect(compactCount(12)).toBe('12');
    expect(compactCount(1200)).toBe('1.2K');
    expect(compactCount(35_000)).toBe('35K');
    expect(compactCount(3_000_000)).toBe('3M');
  });
  it('steps a channel speed like a show page, within 0.5× to 3×', () => {
    expect(stepSpeed(1, 1)).toBe(1.05);
    expect(stepSpeed(1, -1)).toBe(0.95);
    expect(stepSpeed(0.5, -1)).toBe(0.5);
    expect(stepSpeed(3, 1)).toBe(3);
  });
  it('finds a channel page from its feed address, not the feed itself', () => {
    expect(channelUrl({ feed_url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCabc', site_url: 'http://www.youtube.com/feeds/videos.xml?channel_id=UCabc' })).toBe('https://www.youtube.com/channel/UCabc');
    expect(channelUrl({ feed_url: 'https://www.youtube.com/feeds/videos.xml?playlist_id=PL1', site_url: '' })).toBe('https://www.youtube.com/playlist?list=PL1');
    expect(channelUrl({ feed_url: 'https://www.youtube.com/feeds/videos.xml?x=1', site_url: 'http://www.youtube.com/feeds/videos.xml?x=1' })).toBeNull();
    expect(channelUrl(null)).toBeNull();
  });
});
