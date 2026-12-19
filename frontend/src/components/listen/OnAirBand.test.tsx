/**
 * @file OnAirBand.test.tsx
 * @description The Up next band: what it says for a loaded episode and for the next one in line, the summary line and where its links lead, and that the real Play button and a press on the radio do the same thing.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayerState } from '@/lib/player/types';
import type { Entry, QueueItem } from '@/types/api';

const api = vi.hoisted(() => ({ togglePlay: vi.fn(), playQueueItem: vi.fn(), openNowPlaying: vi.fn() }));
vi.mock('@/lib/player/api', () => api);
vi.mock('@/components/pictures/LazyPictures', () => ({
  RadioDeskPicture: ({ onPress }: { onPress: () => void }) => (
    <button type="button" data-testid="radio-picture" onClick={onPress}>
      radio
    </button>
  ),
}));

import { OnAirBand } from './OnAirBand';
import { onAirOf } from './model';

const entry = { id: '10', feed_id: '7', title: 'The long episode', duration: 3600, published_at: '2026-10-30T08:00:00Z', feed: { title: 'The Show' }, progress: null } as unknown as Entry;
const queued = { id: '3', kind: 'episode', entry_id: '10', entry } as unknown as QueueItem;
const idle: PlayerState = { item: null, entry: null, kind: null, playing: false, position: 0, duration: 0, rate: 1, chapter: null, sleep: null };

const show = (player: PlayerState, extra: Partial<ComponentProps<typeof OnAirBand>> = {}) =>
  render(
    <OnAirBand
      onAir={onAirOf(player, [queued], () => 1)}
      player={player}
      items={[queued]}
      downloaded={new Set<string>()}
      newCount={4}
      total={3600}
      endsAt="21:40"
      downloadedCount={0}
      episodeCount={1}
      now={Date.parse('2026-10-30T10:00:00Z')}
      phone={false}
      onOpenNew={vi.fn()}
      onOpenDownloaded={vi.fn()}
      {...extra}
    />,
  );

beforeEach(() => vi.clearAllMocks());

describe('OnAirBand', () => {
  it('speaks of the next episode when nothing is loaded, and Play plays it', () => {
    show(idle);
    expect(screen.getByText(/Next up · The Show/)).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'The long episode' })).not.toBeNull();
    fireEvent.click(screen.getByTestId('onair-play'));
    expect(api.playQueueItem).toHaveBeenCalledWith('3');
  });

  it('says On air and pauses what plays; a press on the radio does the same', () => {
    const playing: PlayerState = { ...idle, item: queued, entry, kind: 'episode', playing: true, position: 1800, duration: 3600 };
    show(playing);
    expect(screen.getByText(/On air · The Show/)).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Pause' })).not.toBeNull();
    fireEvent.click(screen.getByTestId('onair-play'));
    fireEvent.click(screen.getByTestId('radio-picture'));
    expect(api.togglePlay).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50');
  });

  it('opens New and Downloaded from the summary and says when the list ends', () => {
    const p = { onOpenNew: vi.fn(), onOpenDownloaded: vi.fn() };
    show(idle, p);
    fireEvent.click(screen.getByRole('button', { name: '4 new' }));
    fireEvent.click(screen.getByRole('button', { name: '0 of 1 downloaded' }));
    expect(p.onOpenNew).toHaveBeenCalledOnce();
    expect(p.onOpenDownloaded).toHaveBeenCalledOnce();
    expect(screen.getByTestId('onair-pills').textContent).toContain('ends around 21:40');
  });

  it('leaves out New when none wait', () => {
    show(idle, { newCount: 0 });
    expect(screen.queryByRole('button', { name: /new$/ })).toBeNull();
  });
});
