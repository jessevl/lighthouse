/**
 * @file native.test.ts
 * @description YouTube's own controls for one video (More, Quality): the player is rebuilt with controls on at the same second, our layer steps aside (the store says native), and the next video is ours again with controls off.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Entry } from '@/types/api';
import type { YTPlayer, YTPlayerOptions } from './loader';

const made: { vars: Record<string, string | number>; player: YTPlayer; destroyed: boolean; ready: () => void }[] = [];

vi.mock('./loader', () => ({
  YT_STATE: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 },
  loadYouTubeApi: () =>
    Promise.resolve({
      Player: class {
        constructor(_el: HTMLElement, o: YTPlayerOptions) {
          const rec = {
            vars: o.playerVars ?? {},
            destroyed: false,
            ready: () => o.events?.onReady?.({ target: this as unknown as YTPlayer }),
            player: this as unknown as YTPlayer,
          };
          made.push(rec);
        }
        getCurrentTime = () => 123.4;
        getDuration = () => 1200;
        getPlayerState = () => 1;
        getPlaybackRate = () => 1;
        getAvailablePlaybackRates = () => [1];
        isMuted = () => false;
        getVolume = () => 100;
        playVideo = () => undefined;
        pauseVideo = () => undefined;
        stopVideo = () => undefined;
        seekTo = () => undefined;
        setPlaybackRate = () => undefined;
        mute = () => undefined;
        unMute = () => undefined;
        setVolume = () => undefined;
        loadVideoById = () => undefined;
        destroy = () => {
          const rec = made.find((m) => m.player === (this as unknown as YTPlayer));
          if (rec) rec.destroyed = true;
        };
      },
    }),
}));
vi.mock('./sponsor', () => ({ findSkip: () => null, getChannelRules: () => Promise.resolve({ skip_sponsors: false, speed: 1 }), getSegments: () => Promise.resolve([]), segmentKey: () => '', skipMessage: () => '' }));

import { videoEngine } from './engine';
import { useVideoStore } from './store';

const entry = (id: string, vid: string): Entry => ({ id, feed_id: 'f1', title: 'T', url: `https://www.youtube.com/watch?v=${vid}`, duration: 1200, media_meta: { video_id: vid }, progress: null }) as Entry;
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('YouTube controls for one video', () => {
  it('rebuilds the player with controls on at the same second, and the next video goes back to ours', async () => {
    const holder = document.createElement('div');
    videoEngine.attach(holder);
    videoEngine.open(entry('e1', 'abcdefghijk'));
    await flush();
    made[0].ready();
    expect(made[0].vars.controls).toBe(0);

    videoEngine.setNative(true);
    await flush();
    expect(made[0].destroyed).toBe(true);
    expect(made[1].vars).toMatchObject({ controls: 1, fs: 1, disablekb: 0, start: 123 });
    expect(useVideoStore.getState().native).toBe(true);
    made[1].ready();

    videoEngine.open(entry('e2', 'zyxwvutsrqp'));
    await flush();
    expect(made[1].destroyed).toBe(true);
    expect(made[2].vars).toMatchObject({ controls: 0, disablekb: 1 });
    expect(useVideoStore.getState().native).toBe(false);
  });
});
