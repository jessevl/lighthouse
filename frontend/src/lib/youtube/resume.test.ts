/**
 * @file resume.test.ts
 * @description Resume across devices: a fresher saved place read after the page opened moves a video that has barely started, and leaves one that has moved on or been sought alone. The player never loads here (its script is held back).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '@/types/api';

vi.mock('./loader', () => ({ loadYouTubeApi: () => new Promise(() => undefined), YT_STATE: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } }));
vi.mock('./sponsor', () => ({ findSkip: () => null, getChannelRules: () => Promise.resolve({ skip_sponsors: false, speed: 1 }), getSegments: () => Promise.resolve([]), segmentKey: () => '', skipMessage: () => '' }));

import { videoEngine } from './engine';
import { useVideoStore } from './store';

const entry = (seconds: number | null, id = 'e1'): Entry =>
  ({ id, feed_id: 'f1', title: 'T', url: 'https://www.youtube.com/watch?v=abcdefghijk', duration: 1200, media_meta: { video_id: 'abcdefghijk' }, progress: seconds == null ? null : { seconds, fraction: seconds / 1200, duration: 1200, updated_at: 1 } }) as Entry;

describe('refreshResume', () => {
  beforeEach(() => {
    useVideoStore.setState({ entry: null });
  });
  it('moves a video that has barely started to the newer place', () => {
    videoEngine.open(entry(100));
    expect(useVideoStore.getState().position).toBe(100);
    videoEngine.refreshResume(entry(400));
    expect(useVideoStore.getState().position).toBe(400);
  });
  it('leaves a video that moved on, or a place that barely differs', () => {
    videoEngine.open(entry(100));
    useVideoStore.setState({ position: 130 });
    videoEngine.refreshResume(entry(400));
    expect(useVideoStore.getState().position).toBe(130);
    videoEngine.open(entry(500, 'e2'));
    videoEngine.refreshResume(entry(502, 'e2'));
    expect(useVideoStore.getState().position).toBe(500);
  });
});
