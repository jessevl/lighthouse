/**
 * @file VideoTile.test.tsx
 * @description The tile's states: a bar for a started video, the Watched mark for a finished one, and the Not interested / Fewer like this keys.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '@/types/api';
import { useMenusStore } from '@/stores/menus';
import { VideoTile } from './VideoTile';

const entry = (over: Partial<Entry> = {}): Entry =>
  ({ id: '1', feed_id: '7', title: 'Building a workbench vlog', url: 'https://www.youtube.com/watch?v=abc', published_at: '2026-10-27T10:00:00Z', duration: 600, ...over }) as Entry;
const prog = (fraction: number) => ({ seconds: null, fraction, duration: 600, updated_at: 0 });

afterEach(cleanup);

describe('VideoTile', () => {
  it('shows a bar for a started video and the Watched mark for a finished one', () => {
    const { container, rerender } = render(<VideoTile entry={entry({ progress: prog(0.4) })} onOpen={vi.fn()} />);
    expect(container.querySelector('.wt-prog')).not.toBeNull();
    expect(screen.queryByTestId('tile-watched')).toBeNull();
    rerender(<VideoTile entry={entry({ progress: prog(0.97) })} onOpen={vi.fn()} />);
    expect(screen.getByTestId('tile-watched')).toBeTruthy();
    expect(container.querySelector('.wt-prog')).toBeNull();
  });
  it('N leaves the video out and F opens the word rule for videos', () => {
    const notInterested = vi.fn();
    render(<VideoTile entry={entry()} onOpen={vi.fn()} onSkip={vi.fn()} onNotInterested={notInterested} />);
    const tile = screen.getByTestId('watch-tile');
    fireEvent.keyDown(tile, { key: 'n' });
    expect(notInterested).toHaveBeenCalledOnce();
    fireEvent.keyDown(tile, { key: 'f' });
    expect(useMenusStore.getState().muteDraft).toMatchObject({ videos: true, feedId: '7', title: 'Building a workbench vlog' });
  });
});
