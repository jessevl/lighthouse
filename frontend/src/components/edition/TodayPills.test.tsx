/**
 * @file TodayPills.test.tsx
 * @vitest-environment jsdom
 * @description Today's pills: This week is always there and opens the reading week; What's new shows only while this build's notes are unseen, lists them on Open, and is gone once the card is closed (and stays gone on the next visit).
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TodayPills } from './TodayPills';

vi.mock('@/components/pictures/LazyPictures', () => ({ ParcelPicture: () => <span data-testid="parcel" /> }));

const notes = Buffer.from('feat(today): pills after the date\nfix(sync): the beam sails again\nchore: tidy', 'utf8').toString('base64');

describe('TodayPills', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubEnv('VITE_APP_VERSION', '0.2.0');
    vi.stubEnv('VITE_WHATS_NEW', notes);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('opens the reading week from This week', () => {
    render(<TodayPills />);
    expect(screen.queryByTestId('reading-week-card')).toBeNull();
    fireEvent.click(screen.getByTestId('edition-week-pill'));
    expect(screen.getByTestId('reading-week-card')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('reading-week-card')).toBeNull();
  });

  it('shows What\'s new once: Open lists the notes, closing marks them seen', () => {
    const first = render(<TodayPills />);
    const pill = screen.getByTestId('edition-news-pill');
    expect(pill.textContent).toContain('2 changes');
    fireEvent.click(pill);
    const card = screen.getByTestId('whats-new-card');
    expect(card.textContent).toContain('Pills after the date');
    expect(card.textContent).toContain('Fixed');
    expect(screen.getByTestId('edition-news-pill')).toBeTruthy();
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(screen.queryByTestId('edition-news-pill')).toBeNull();
    first.unmount();
    render(<TodayPills />);
    expect(screen.queryByTestId('edition-news-pill')).toBeNull();
  });

  it('has no What\'s new pill in a build without notes', () => {
    vi.stubEnv('VITE_WHATS_NEW', '');
    render(<TodayPills />);
    expect(screen.queryByTestId('edition-news-pill')).toBeNull();
    expect(screen.getByTestId('edition-week-pill')).toBeTruthy();
  });
});
