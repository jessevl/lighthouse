/**
 * @file WatchSearch.test.tsx
 * @description Search YouTube: a search shows a placeholder at once, then channels with Follow and videos; a failure says so and offers Try again; a result opens through the server without following anything.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { YouTubeSearchResult } from '@/types/api';

const search = vi.fn();
const open = vi.fn();
vi.mock('@/api/client', () => ({ api: { searchYouTube: (...a: unknown[]) => search(...a), openYouTubeVideo: (...a: unknown[]) => open(...a) } }));
const openVideo = vi.fn();
vi.mock('./open-video', () => ({ openVideo: (e: unknown) => openVideo(e) }));

import { WatchSearch } from './WatchSearch';

const result: YouTubeSearchResult = {
  channels: [{ channel_id: 'UCchalkandstring00000000', title: 'Chalk and String', handle: '@chalkandstring', avatar: '', subscribers: '1M subscribers', description: '', feed_url: '' }],
  videos: [{ video_id: 'knotsvideo1', title: 'Knots', channel_id: 'UCchalkandstring00000000', channel_title: 'Chalk and String', duration: 592, published: '9 years ago', views: '3M views', thumbnail: '' }],
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const type = (q: string) => {
  fireEvent.change(screen.getByTestId('yt-search-input'), { target: { value: q } });
  fireEvent.submit(screen.getByRole('search'));
};

describe('WatchSearch', () => {
  it('shows a skeleton, then channels and videos', async () => {
    search.mockReturnValue(new Promise((r) => setTimeout(() => r(result), 20)));
    render(<WatchSearch phone />);
    type('vectors');
    expect(screen.getByTestId('yt-skeleton')).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTestId('yt-video')).toHaveLength(1));
    expect(screen.getByTestId('yt-follow').textContent).toBe('Follow');
    expect(screen.getByText('@chalkandstring · 1M subscribers')).toBeTruthy();
  });
  it('says so when YouTube does not answer, and tries again', async () => {
    search.mockResolvedValueOnce({ videos: [], channels: [], unavailable: true }).mockResolvedValueOnce(result);
    render(<WatchSearch phone />);
    type('vectors');
    await waitFor(() => screen.getByText(/YouTube did not answer/));
    fireEvent.click(screen.getByText('Try again'));
    await waitFor(() => expect(screen.getAllByTestId('yt-video')).toHaveLength(1));
  });
  it('opens a result through the server and plays it', async () => {
    search.mockResolvedValue(result);
    open.mockResolvedValue({ id: 'e1' });
    render(<WatchSearch phone />);
    type('vectors');
    await waitFor(() => screen.getByTestId('yt-video'));
    fireEvent.click(screen.getByRole('button', { name: /Knots/ }));
    await waitFor(() => expect(openVideo).toHaveBeenCalledWith({ id: 'e1' }));
    expect(open).toHaveBeenCalledWith(result.videos[0], '');
  });
});
