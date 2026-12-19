/**
 * @file WatchBand.test.tsx
 * @description The Watch later band: what it says for the next video in line and for a loaded one, the pills and where they lead, and that the real Play button and a press on the cinema's screen do the same thing.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDLE_VIDEO, useVideoStore } from '@/lib/youtube/store';
import { useMediaStore } from '@/stores/media';
import type { Entry, QueueItem } from '@/types/api';

const engine = vi.hoisted(() => ({ toggle: vi.fn(), open: vi.fn(), setPlayAll: vi.fn() }));
vi.mock('@/lib/youtube/engine', () => ({ videoEngine: engine }));
vi.mock('@/components/pictures/LazyPictures', () => ({
  CinemaPicture: ({ onPress }: { onPress: () => void }) => (
    <button type="button" data-testid="cinema-picture" onClick={onPress}>
      screen
    </button>
  ),
}));

import { WatchBand } from './WatchBand';

const video = {
  id: '10',
  feed_id: '7',
  title: 'Hand tools for small boats',
  duration: 1080,
  feed: { title: 'Workbench' },
  progress: { seconds: 270, fraction: 0.25, duration: 1080, updated_at: 1 },
} as unknown as Entry;
const queued = { id: '3', kind: 'video', entry_id: '10', entry: video } as unknown as QueueItem;

const show = (extra: Partial<Parameters<typeof WatchBand>[0]> = {}) => render(<WatchBand items={[queued]} left={810} newCount={4} phone={false} {...extra} />);

beforeEach(() => {
  vi.clearAllMocks();
  useVideoStore.setState({ ...IDLE_VIDEO });
  useMediaStore.setState({ watchView: { name: 'later' } });
});
afterEach(cleanup);

describe('WatchBand', () => {
  it('speaks of the next video, says where it was left, and Play opens it', () => {
    show();
    expect(screen.getByText(/Continue watching · Workbench/)).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Hand tools for small boats' })).not.toBeNull();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25');
    fireEvent.click(screen.getByTestId('watch-band-play'));
    expect(engine.open).toHaveBeenCalledWith(video);
    expect(useMediaStore.getState().watchView).toEqual({ name: 'video', entryId: '10' });
  });

  it('says Now playing and pauses what plays; a press on the screen does the same', () => {
    show();
    act(() => useVideoStore.setState({ entry: video, playing: true, position: 540, duration: 1080 }));
    expect(screen.getByText(/Now playing · Workbench/)).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Pause' })).not.toBeNull();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50');
    fireEvent.click(screen.getByTestId('watch-band-play'));
    fireEvent.click(screen.getByTestId('cinema-picture'));
    expect(engine.toggle).toHaveBeenCalledTimes(2);
  });

  it('sums up what follows, and opens New from the summary', () => {
    show();
    expect(screen.getByTestId('watch-pills').textContent).toContain('The last one');
    expect(screen.getByTestId('watch-pills').textContent).toContain('in all');
    fireEvent.click(screen.getByRole('button', { name: '4 new' }));
    expect(useMediaStore.getState().watchView).toEqual({ name: 'new' });
  });

  it('counts the videos that follow, and leaves out New when nothing waits', () => {
    const more = { ...queued, id: '4', entry_id: '11', entry: { ...video, id: '11' } } as unknown as QueueItem;
    show({ items: [queued, more], newCount: 0 });
    expect(screen.getByTestId('watch-pills').textContent).toContain('Then 1 more');
    expect(screen.queryByRole('button', { name: /new$/ })).toBeNull();
  });
});
