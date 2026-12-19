/**
 * @file menus.test.tsx
 * @description The speed and sleep menus open from their pills, apply a choice in one tap and close: a preset sets the speed, a sleep choice starts the timer and the pill says so, and neither renders in a loop (a selector that built a new object every render once crashed the open menu).
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { usePlayerStore } from '@/lib/player/store';
import type { Entry, QueueItem } from '@/types/api';
import { RatePill, SleepPill } from './parts';
import { usePlayerState } from '@/lib/player/api';

const entry = { id: 'e1', feed_id: 'f1', title: 'An episode', enclosures: [] } as unknown as Entry;
const item = { id: 'q1', queue: 'up_next', kind: 'episode', entry_id: 'e1', ref: '', title: 'An episode', position: 1, added_at: 0, entry } as QueueItem;

function Pills() {
  const player = usePlayerState();
  return (
    <>
      <RatePill rate={player.rate} />
      <SleepPill player={player} />
    </>
  );
}

describe('the speed and sleep menus', () => {
  beforeEach(() => {
    usePlayerStore.setState({ item, entry, kind: 'episode', playing: false, position: 10, duration: 1800, rate: 1, sleep: null, chapters: [], rules: null, phone: false });
  });
  afterEach(() => usePlayerStore.setState({ item: null, entry: null, kind: null, sleep: null }));

  it('opens the speed menu, applies a preset in one tap and closes', () => {
    render(<Pills />);
    expect(screen.queryByTestId('pill-menu')).toBeNull();
    act(() => fireEvent.click(screen.getByTestId('player-speed')));
    expect(screen.getByTestId('pill-menu')).toBeTruthy();
    expect(screen.getByTestId('speed-value').textContent).toBe('1×');
    act(() => fireEvent.click(screen.getByTestId('speed-1.5')));
    expect(usePlayerStore.getState().rate).toBe(1.5);
    expect(screen.queryByTestId('pill-menu')).toBeNull();
  });

  it('steps finely and keeps the menu open', () => {
    render(<Pills />);
    act(() => fireEvent.click(screen.getByTestId('player-speed')));
    act(() => fireEvent.click(screen.getByTestId('speed-faster')));
    expect(usePlayerStore.getState().rate).toBe(1.05);
    expect(screen.getByTestId('pill-menu')).toBeTruthy();
  });

  it('offers the sound options and the scope for an episode', () => {
    render(<Pills />);
    act(() => fireEvent.click(screen.getByTestId('player-speed')));
    expect(screen.getByTestId('trim-silence').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('voice-boost')).toBeTruthy();
    expect(screen.getByText('For everything')).toBeTruthy();
  });

  it('starts a sleep timer from the menu and shows it on the pill', () => {
    render(<Pills />);
    act(() => fireEvent.click(screen.getByTestId('player-sleep')));
    for (const m of [5, 10, 15, 30, 45, 60]) expect(screen.getByTestId(`sleep-${m}`)).toBeTruthy();
    act(() => fireEvent.click(screen.getByTestId('sleep-end')));
    expect(usePlayerStore.getState().sleep).toEqual({ kind: 'end' });
    expect(screen.getByTestId('player-sleep').textContent).toContain('End of episode');
    expect(screen.queryByTestId('pill-menu')).toBeNull();
  });

  it('shows no chapter choice without chapters', () => {
    render(<Pills />);
    act(() => fireEvent.click(screen.getByTestId('player-sleep')));
    expect(screen.queryByTestId('sleep-chapter')).toBeNull();
  });
});
