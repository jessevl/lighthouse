/**
 * @file dock.test.tsx
 * @description A video away from its page shows in one of three places, and every switch goes where its picture
 * says: the floating window by default (FloatPlayer), Play in the bar (the band), Shrink to the corner (the pill),
 * and from the pill Float or Play in the bar again. Only one of them is ever on screen.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { usePlayerStore } from '@/lib/player/store';
import type { Entry, QueueItem } from '@/types/api';
import { Band } from './Band';
import { FloatPlayer } from './FloatPlayer';

const entry = { id: 'v1', feed_id: 'c1', title: 'Why you cannot touch Stonehenge', image_url: 'https://img.example/t.jpg', url: 'https://www.youtube.com/watch?v=abc' } as Entry;
const item: QueueItem = { id: 'q1', queue: 'watch_later', kind: 'video', entry_id: 'v1', ref: 'abc', title: entry.title, position: 0, added_at: 0, entry } as QueueItem;

const both = () =>
  render(
    <>
      <Band />
      <FloatPlayer />
    </>,
  );

describe('where a video shows away from its page', () => {
  beforeEach(() => {
    localStorage.clear();
    usePlayerStore.setState({ item, entry, kind: 'video', playing: true, position: 60, duration: 1500, rate: 1, minimised: false, videoDock: 'float', floatCorner: 'br' });
  });
  afterEach(() => usePlayerStore.setState({ item: null, entry: null, kind: null, playing: false }));

  it('floats by default, and each switch lands where its picture says', () => {
    both();
    expect(screen.getByTestId('float-player')).toBeTruthy();
    expect(screen.queryByTestId('band')).toBeNull();

    act(() => fireEvent.click(screen.getByTestId('float-to-bar')));
    expect(screen.queryByTestId('float-player')).toBeNull();
    expect(screen.getByTestId('band').hasAttribute('data-mini')).toBe(false);

    act(() => fireEvent.click(screen.getByTestId('band-minimise')));
    expect(screen.getByTestId('band').getAttribute('data-mini')).toBe('true');

    // From the pill: Float, or the bar again.
    act(() => fireEvent.click(screen.getByTestId('band-float')));
    expect(screen.getByTestId('float-player')).toBeTruthy();
    expect(screen.queryByTestId('band')).toBeNull();

    act(() => fireEvent.click(screen.getByTestId('float-to-pill')));
    expect(screen.getByTestId('band').getAttribute('data-mini')).toBe('true');
    act(() => fireEvent.click(screen.getByTestId('band-expand')));
    expect(screen.getByTestId('band').hasAttribute('data-mini')).toBe(false);
    // The bar offers Float too.
    act(() => fireEvent.click(screen.getByTestId('band-float')));
    expect(screen.getByTestId('float-player')).toBeTruthy();
  });

  it('renders the window at the top of the document, outside the app frame', () => {
    // The frame is a stacking context of its own; inside it the window would lie under the video layer, which then
    // took every click and drag meant for the window's controls.
    const { container } = both();
    const win = screen.getByTestId('float-player');
    expect(container.contains(win)).toBe(false);
    expect(win.parentElement).toBe(document.body);
  });

  it('remembers the choice on this device', () => {
    both();
    act(() => fireEvent.click(screen.getByTestId('float-to-bar')));
    expect(JSON.parse(localStorage.getItem('lighthouse-player') ?? '{}')).toMatchObject({ videoDock: 'bar', minimised: false });
  });

  it('never floats an episode: audio has the bar and the pill', () => {
    usePlayerStore.setState({ kind: 'episode' });
    both();
    expect(screen.queryByTestId('float-player')).toBeNull();
    expect(screen.getByTestId('band')).toBeTruthy();
    expect(screen.queryByTestId('band-float')).toBeNull();
  });
});
