/**
 * @file tv.test.tsx
 * @description The guide page greets and offers channels, lists the lineup on numbered shelves with what is on, and a
 * tile tunes in and opens the player page; the player page shows the channel on (on now with time left, then next and
 * later, the rest of its shelf) and takes the
 * remote's keys (channel numbers, Back, volume), keeps favourites on their own shelf, shows the guide grid, turns off
 * after the sleep timer, and the player starting something turns the TV off.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tvEngine, useTvStore } from '@/lib/tv/engine';
import { usePlayerStore } from '@/lib/player/store';
import type { TvChannel } from '@/types/api';
import { useMediaStore } from '@/stores/media';
import { TvGuideView } from './TvGuideView';
import { TvView } from './TvView';

vi.mock('@/components/shell/SyncStatus', () => ({ BarSync: () => null, SyncStatus: () => null }));

const ch = (id: string, name: string, group: TvChannel['group']): TvChannel => ({ id, name, group, language: 'eng', logo: '', quality: '1080p', streams: [`https://x.example/${id}.m3u8`] });
const listing = { checked_at: 0, channels: [ch('earth', 'BBC Earth', 'nature'), ch('gear', 'Top Gear', 'travel'), ch('f24', 'France 24', 'news')] };
const min = 60_000;
const t0 = Date.now() - 20 * min;
const guide = {
  checked_at: 0,
  programmes: {
    earth: [
      { start: t0, stop: t0 + 60 * min, title: 'Planet Earth', subtitle: 'Islands', episode: 'S2 E1', description: 'Islands are the land of the free.', category: 'Nature' },
      { start: t0 + 60 * min, stop: t0 + 120 * min, title: 'Frozen Planet' },
      { start: t0 + 120 * min, stop: t0 + 180 * min, title: 'Blue Planet' },
    ],
  },
};

describe('TV', () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation(() => 'maybe');
    useTvStore.setState({ listing, guide, guideAt: Date.now(), loading: false, error: null, favourites: [], last: null, previous: null, view: 'channels', slept: null });
  });
  afterEach(() => {
    tvEngine.stop();
    vi.restoreAllMocks();
  });

  it('shelves the lineup with what is on, and a tile tunes in and opens the player page', () => {
    const { unmount } = render(<TvGuideView phone={false} />);
    expect(screen.getByRole('region', { name: 'Nature' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Travel and motoring' })).toBeTruthy();
    // Before a channel is on, the screen greets and offers channels to start with.
    expect(screen.getByTestId('tv-welcome').textContent).toMatch(/Good (morning|afternoon|evening)|Quiet hours/);
    const tiles = screen.getAllByTestId('tv-tile');
    expect(tiles[0].textContent).toContain('Planet Earth');
    expect(tiles[0].textContent).toContain('1');
    expect(tiles[1].textContent).toContain('Live · 1080p');
    act(() => fireEvent.click(tiles[0]));
    expect(useTvStore.getState().channel?.id).toBe('earth');
    expect(tvEngine.element().getAttribute('src')).toBe('https://x.example/earth.m3u8');
    expect(tiles[0].getAttribute('aria-pressed')).toBe('true');
    expect(useMediaStore.getState().watchView).toEqual({ name: 'tvplay' });
    unmount();
    render(<TvView phone={false} />);
    // Under the screen, as under a video: the channel row, the description box, Coming up beside it.
    expect(screen.getByTestId('tv-now').textContent).toContain('Planet Earth');
    const about = screen.getByTestId('tv-about').textContent;
    expect(about).toContain('Islands · S2 E1');
    expect(about).toContain('40 min left');
    const coming = screen.getByTestId('tv-coming').textContent;
    expect(coming).toContain('Frozen Planet');
    expect(coming).toContain('Blue Planet');
    expect(screen.getByTestId('tv-foot').textContent).toContain('40 min left');
    // Down goes to the next channel in the lineup.
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    });
    expect(useTvStore.getState().channel?.id).toBe('gear');
    expect(screen.getByText('This channel has no programme guide.')).toBeTruthy();
  });

  it('tunes by number, goes back to the channel before, and sets the volume from the keys', () => {
    act(() => tvEngine.tune(listing.channels[1]));
    render(<TvView phone={false} />);
    const key = (k: string) =>
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
      });
    key('3');
    expect(useTvStore.getState().channel?.id).toBe('f24');
    key('1');
    expect(useTvStore.getState().channel?.id).toBe('earth');
    key('Backspace');
    expect(useTvStore.getState().channel?.id).toBe('f24');
    tvEngine.setVolume(0.5, true);
    key('ArrowRight');
    expect(useTvStore.getState().volume).toBe(0.6);
    expect(useTvStore.getState().toast?.text).toBe('Volume 60%');
  });

  it('keeps favourites on their own shelf first, and shows the guide grid', () => {
    render(<TvGuideView phone={false} />);
    act(() => tvEngine.toggleFavourite(listing.channels[2]));
    const shelves = screen.getAllByRole('region').filter((r) => r.classList.contains('tv-shelf'));
    expect(shelves[0].getAttribute('aria-label')).toBe('Favourites');
    expect(shelves[0].textContent).toContain('France 24');
    act(() => fireEvent.click(screen.getByTestId('tv-guide-tab')));
    const grid = screen.getByTestId('tv-guide-grid');
    expect(grid.textContent).toContain('Planet Earth');
    expect(grid.textContent).toContain('No guide for this channel');
  });

  it('turns off after the sleep timer, and offers the channel again', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
    try {
      render(<TvGuideView phone={false} />);
      act(() => tvEngine.tune(listing.channels[0]));
      act(() => tvEngine.setSleep(15));
      expect(useTvStore.getState().sleep?.choice).toBe(15);
      act(() => {
        vi.advanceTimersByTime(15 * 60_000 + 1500);
      });
      expect(useTvStore.getState().channel).toBeNull();
      expect(screen.getByTestId('tv-welcome').textContent).toContain('The sleep timer turned BBC Earth off.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('moves on to the next stream when one fails, and says so when none is left', () => {
    tvEngine.tune({ ...ch('earth', 'BBC Earth', 'nature'), streams: ['https://a.example/1.m3u8', 'https://a.example/2.m3u8'] });
    const el = tvEngine.element();
    act(() => {
      el.dispatchEvent(new Event('error'));
    });
    expect(el.getAttribute('src')).toBe('https://a.example/2.m3u8');
    act(() => {
      el.dispatchEvent(new Event('error'));
    });
    expect(useTvStore.getState().failed).toBe(true);
    // Noted for the visit: zapping passes it by.
    expect(useTvStore.getState().unplayable).toContain('earth');
    act(() => tvEngine.tune(listing.channels[2]));
    act(() => tvEngine.zap(1));
    expect(useTvStore.getState().channel?.id).toBe('gear');
  });

  it('turns off when the player starts something', () => {
    tvEngine.tune(ch('earth', 'BBC Earth', 'nature'));
    expect(useTvStore.getState().channel).not.toBeNull();
    act(() => {
      usePlayerStore.setState({ playing: true });
    });
    expect(useTvStore.getState().channel).toBeNull();
    usePlayerStore.setState({ playing: false });
  });
});
