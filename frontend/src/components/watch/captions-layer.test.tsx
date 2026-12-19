/**
 * @file captions-layer.test.tsx
 * @description The captions we draw: the cue at the playhead shows, nothing between cues or while off, the CC menu lists tracks with the automatic one marked and says so for a video without tracks, and the covers carry the video's own frame.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { IDLE_VIDEO, useVideoStore } from '@/lib/youtube/store';
import type { Entry, StoryboardLevel } from '@/types/api';
import { CaptionLayer } from './CaptionLayer';
import { VideoHost } from './VideoHost';
import { PromoCover } from './Fill';
import { forgetStoryboards } from './useStoryboard';
import { VideoControls } from './VideoControls';

const entry = (over: Partial<Entry> = {}): Entry =>
  ({ id: '1', feed_id: '7', title: 'A quiet walk', url: 'https://www.youtube.com/watch?v=abcdefghijk', published_at: '2026-10-27T10:00:00Z', created_at: '2026-10-27T10:00:00Z', content: '', enclosures: null, tags: [], media_meta: { video_id: 'abcdefghijk' }, duration: 600, image_url: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg', feed: { title: 'Slow Walks' }, ...over }) as Entry;

const level: StoryboardLevel = { width: 160, height: 90, count: 20, cols: 5, rows: 4, interval_ms: 10000, sheets: ['https://i.ytimg.com/sb/abcdefghijk/storyboard3_L2/M0.jpg?sigh=x'] };
const cues = [
  { s: 1000, e: 3000, t: 'Hello there' },
  { s: 4000, e: 6000, t: 'Second line' },
];

beforeEach(() => {
  forgetStoryboards();
  vi.spyOn(api, 'getStoryboard').mockResolvedValue({ levels: [level] });
  useVideoStore.setState({ ...IDLE_VIDEO });
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  useVideoStore.setState({ ...IDLE_VIDEO });
});

describe('CaptionLayer', () => {
  it('draws the cue at the playhead and nothing between cues', () => {
    useVideoStore.setState({ captions: true, captionState: 'ours', captionCues: cues, position: 1.5 });
    render(<CaptionLayer active />);
    expect(screen.getByTestId('video-caption').textContent).toBe('Hello there');
    act(() => useVideoStore.setState({ position: 3.5 }));
    expect(screen.queryByTestId('video-caption')).toBeNull();
    act(() => useVideoStore.setState({ position: 4.2 }));
    expect(screen.getByTestId('video-caption').textContent).toBe('Second line');
  });
  it('draws nothing while captions are off or YouTube shows them', () => {
    useVideoStore.setState({ captionState: 'off', captionCues: cues, position: 1.5 });
    render(<CaptionLayer active={false} />);
    expect(screen.queryByTestId('video-caption')).toBeNull();
    act(() => useVideoStore.setState({ captionState: 'youtube' }));
    expect(screen.queryByTestId('video-caption')).toBeNull();
  });
});

describe('the CC menu', () => {
  it('lists the tracks with the automatic one marked', () => {
    useVideoStore.setState({ entry: entry(), ready: true, captionTracks: [{ lang: 'en', name: 'English', auto: false }, { lang: 'en', name: 'English', auto: true }] });
    render(<VideoControls />);
    fireEvent.click(screen.getByTestId('vc-captions'));
    const menu = screen.getByTestId('vc-captions-menu');
    expect(menu.textContent).toContain('English (auto-generated)');
    expect(menu.textContent).toContain('Off');
  });
  it('says so when the video has no captions', () => {
    useVideoStore.setState({ entry: entry(), ready: true, captionTracks: [] });
    render(<VideoControls />);
    fireEvent.click(screen.getByTestId('vc-captions'));
    expect(screen.getByTestId('vc-captions-menu').textContent).toContain('This video has no captions.');
  });
});

describe('PromoCover', () => {
  it('shows the video\'s own frame, the nearest one in time', async () => {
    useVideoStore.setState({ entry: entry(), position: 7 });
    render(<PromoCover shown stillSrc="" />);
    await act(async () => {});
    const el = document.querySelector('.wt-promo-fill') as HTMLElement;
    expect(el.style.backgroundImage).toContain('storyboard3_L2');
    // 7 s of 10 s frames is nearest frame 1: column 1 of 5, row 0.
    expect(el.style.backgroundPosition).toBe('25% 0%');
  });
});

describe('the docked bar', () => {
  it('docks the bar under the picture only while YouTube draws the captions', async () => {
    const stage = document.createElement('div');
    stage.setAttribute('data-video-slot', 'stage');
    document.body.append(stage);
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 428, right: 640, bottom: 428, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    render(<VideoHost />);
    await act(async () => {
      useVideoStore.setState({ entry: entry(), videoId: 'abcdefghijk', captions: true, captionState: 'ours' });
    });
    const host = document.querySelector('[data-video-host]') as HTMLElement;
    expect(host.hasAttribute('data-docked')).toBe(false);
    await act(async () => {
      useVideoStore.setState({ captionState: 'youtube' });
    });
    expect(host.hasAttribute('data-docked')).toBe(true);
    await act(async () => {
      useVideoStore.setState({ captionState: 'off', captions: false });
    });
    expect(host.hasAttribute('data-docked')).toBe(false);
    stage.remove();
  });
});
