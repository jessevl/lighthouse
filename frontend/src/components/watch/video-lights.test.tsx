import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { KEYS } from '@/lib/storage-keys';
import { clockOf } from '@/lib/clock';
import { useVideoLayout } from '@/lib/youtube/layout';
import { IDLE_VIDEO, sayOnVideo, useVideoStore } from '@/lib/youtube/store';
import type { Entry, StoryboardLevel } from '@/types/api';
import { Scrubber } from './Scrubber';
import { forgetStoryboards } from './useStoryboard';
import { VideoAmbient } from './VideoAmbient';
import { VideoControls } from './VideoControls';
import { VideoHost } from './VideoHost';

const entry = (over: Partial<Entry> = {}): Entry =>
  ({ id: '1', feed_id: '7', title: 'A quiet walk', url: 'https://www.youtube.com/watch?v=abcdefghijk', published_at: '2026-10-27T10:00:00Z', created_at: '2026-10-27T10:00:00Z', content: '', enclosures: null, tags: [], media_meta: { video_id: 'abcdefghijk' }, duration: 600, image_url: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg', feed: { title: 'Slow Walks' }, ...over }) as Entry;

const level: StoryboardLevel = { width: 80, height: 45, count: 108, cols: 10, rows: 10, interval_ms: 2000, sheets: ['https://i.ytimg.com/sb/abcdefghijk/storyboard3_L1/M0.jpg?sigh=a', 'https://i.ytimg.com/sb/abcdefghijk/storyboard3_L1/M1.jpg?sigh=a'] };

beforeEach(() => {
  forgetStoryboards();
  vi.spyOn(api, 'getStoryboard').mockResolvedValue({ levels: [], unavailable: true });
  useVideoStore.setState({ ...IDLE_VIDEO });
  localStorage.removeItem(KEYS.videoLights);
  useVideoLayout.setState({ lights: false });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  cleanup();
  document.body.innerHTML = '';
  useVideoStore.setState({ ...IDLE_VIDEO });
});

describe('the controls on the video, after TV', () => {
  it('shows one big Play while a ready video is paused, and none while it plays', () => {
    useVideoStore.setState({ entry: entry(), ready: true, playing: false });
    render(<VideoControls />);
    expect(screen.getByTestId('vc-bigplay')).toBeTruthy();
    act(() => useVideoStore.setState({ playing: true }));
    expect(screen.queryByTestId('vc-bigplay')).toBeNull();
  });

  it('says what is on, the time and when it ends, in full screen only', () => {
    useVideoStore.setState({ entry: entry(), ready: true, playing: true, position: 300, duration: 600, rate: 1.5 });
    const { rerender } = render(<VideoControls />);
    expect(screen.queryByTestId('vc-on')).toBeNull();
    act(() => useVideoStore.setState({ fullscreen: true }));
    rerender(<VideoControls />);
    const on = screen.getByTestId('vc-on').textContent ?? '';
    expect(on).toContain('A quiet walk');
    expect(on).toContain('Slow Walks');
    // 300 s left at 1.5× is 200 s; the minute may tick over while the test runs, so allow either side.
    const soon = [clockOf(Date.now() + 200_000), clockOf(Date.now() + 260_000)];
    expect(soon.some((t) => on.includes(`ends ${t}`))).toBe(true);
  });

  it('puts the lights down and remembers it on this device', () => {
    useVideoStore.setState({ entry: entry(), ready: true, playing: true });
    render(<VideoControls />);
    const button = screen.getByTestId('vc-lights');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button);
    expect(useVideoLayout.getState().lights).toBe(true);
    expect(localStorage.getItem(KEYS.videoLights)).toBe('1');
    expect(screen.getByTestId('vc-lights').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('vc-lights'));
    expect(localStorage.getItem(KEYS.videoLights)).toBeNull();
  });

  it('leaves the lights out on the phone', () => {
    useVideoStore.setState({ entry: entry(), ready: true });
    render(<VideoControls phone />);
    expect(screen.queryByTestId('vc-lights')).toBeNull();
  });
});

describe('a note from a key', () => {
  it('shows on the picture over the stage', async () => {
    const stage = document.createElement('div');
    stage.setAttribute('data-video-slot', 'stage');
    document.body.append(stage);
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360, right: 640, bottom: 360, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    render(<VideoHost />);
    await act(async () => {
      useVideoStore.setState({ entry: entry(), videoId: 'abcdefghijk' });
    });
    expect(screen.queryByTestId('video-note')).toBeNull();
    act(() => sayOnVideo('Speed 1.5×'));
    expect(screen.getByTestId('video-note').textContent).toBe('Speed 1.5×');
  });
});

describe('VideoAmbient', () => {
  it('lights the room from the thumbnail while the video is on the stage, and not while listening only', () => {
    useVideoStore.setState({ entry: entry(), target: 'stage' });
    render(<VideoAmbient entryId="1" />);
    const glow = screen.getByTestId('video-ambient');
    expect(glow.hasAttribute('data-lit')).toBe(true);
    expect((glow.firstElementChild as HTMLElement).style.backgroundImage).toContain('hqdefault.jpg');
    act(() => useVideoStore.setState({ listenOnly: true }));
    expect(glow.hasAttribute('data-lit')).toBe(false);
  });

  it('stays dark for another video, or with the video elsewhere', () => {
    useVideoStore.setState({ entry: entry(), target: 'band' });
    render(<VideoAmbient entryId="1" />);
    expect(screen.getByTestId('video-ambient').hasAttribute('data-lit')).toBe(false);
    cleanup();
    useVideoStore.setState({ target: 'stage' });
    render(<VideoAmbient entryId="2" />);
    expect(screen.getByTestId('video-ambient').hasAttribute('data-lit')).toBe(false);
  });
});

describe('the storyboard', () => {
  it('lights the room from the frame playing now, and moves on with the video', async () => {
    vi.spyOn(api, 'getStoryboard').mockResolvedValue({ levels: [level] });
    // Pictures "load" at once.
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null;
        set src(_: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    useVideoStore.setState({ entry: entry(), target: 'stage', position: 47, duration: 216 });
    render(<VideoAmbient entryId="1" />);
    const glow = screen.getByTestId('video-ambient');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(glow.getAttribute('data-source')).toBe('storyboard');
    const front = () => glow.querySelector<HTMLElement>('[data-front]') as HTMLElement;
    expect(front().style.backgroundImage).toContain('/M0.jpg');
    expect(front().style.backgroundSize).toBe('1000% 1000%');
    // 210 s is frame 105, on the cropped last sheet (8 × 1).
    await act(async () => {
      useVideoStore.setState({ position: 210 });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(front().style.backgroundImage).toContain('/M1.jpg');
    expect(front().style.backgroundSize).toBe('800% 100%');
  });

  it('shows the picture of the moment over the scrubber', () => {
    render(<Scrubber position={0} duration={216} chapters={[]} segments={[]} onSeek={() => undefined} preview={level} />);
    const bar = screen.getByTestId('scrubber');
    bar.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 10, right: 1000, bottom: 10, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    fireEvent.pointerMove(bar, { clientX: 500, pointerType: 'mouse' });
    const frame = screen.getByTestId('scrub-frame');
    expect(frame.style.backgroundImage).toContain('/M0.jpg');
    // 108 s is frame 54: column 4, row 5.
    expect(frame.style.backgroundPosition).toBe(`${(4 / 9) * 100}% ${(5 / 9) * 100}%`);
  });

  it('leaves the scrubber to the time alone without one', () => {
    render(<Scrubber position={0} duration={216} chapters={[]} segments={[]} onSeek={() => undefined} />);
    const bar = screen.getByTestId('scrubber');
    bar.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 10, right: 1000, bottom: 10, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    fireEvent.pointerMove(bar, { clientX: 500, pointerType: 'mouse' });
    expect(screen.queryByTestId('scrub-frame')).toBeNull();
  });
});
