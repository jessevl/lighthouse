/**
 * @file SyncStatus.test.tsx
 * @description The sync dot says the app's words, maps the facts to the suite's states, and refreshes on a click unless offline or fetching.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useConnectivityStore } from '@/stores/connectivity';
import { useFeedsStore } from '@/stores/feeds';
import { useSettingsStore } from '@/stores/settings';
import { SyncStatus } from './SyncStatus';

const refresh = vi.fn(() => Promise.resolve());

describe('SyncStatus', () => {
  beforeEach(() => {
    refresh.mockClear();
    useConnectivityStore.setState({ isOnline: true });
    useSettingsStore.setState({ offlineMode: false });
    useFeedsStore.setState({ feeds: [], refreshing: false, error: null, lastRefreshedAt: null, refresh });
  });

  it('names its state in the label and the title', () => {
    render(<SyncStatus />);
    const dot = screen.getByTestId('sync-dot');
    expect(dot.getAttribute('aria-label')).toBe('Up to date');
    expect(dot.getAttribute('title')).toBe('Up to date');
    expect(dot.getAttribute('data-state')).toBe('synced');
  });

  it('refreshes on a click', () => {
    render(<SyncStatus />);
    fireEvent.click(screen.getByTestId('sync-dot'));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('does not refresh while offline, and says so', () => {
    useConnectivityStore.setState({ isOnline: false });
    render(<SyncStatus />);
    const dot = screen.getByTestId('sync-dot');
    expect(dot.getAttribute('data-state')).toBe('offline');
    expect(dot.getAttribute('aria-label')).toBe('Offline');
    fireEvent.click(dot);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('shows a failed fetch as an error', () => {
    useFeedsStore.setState({ error: 'boom' });
    render(<SyncStatus />);
    expect(screen.getByTestId('sync-dot').getAttribute('data-state')).toBe('error');
  });
});
