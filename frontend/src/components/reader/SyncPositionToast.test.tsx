/**
 * @file SyncPositionToast.test.tsx
 * @description The handoff toast shows the picture it is given (the EPUB reader's phone-to-e-reader moment) in place of the device icon, and shows the icon without one.
 */
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProgressPosition } from '@/hooks/useRemoteProgressSync';
import { SyncPositionToast } from './SyncPositionToast';

const position = { label: '42%' } as ProgressPosition;

describe('SyncPositionToast picture slot', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('renders the picture beside the words', () => {
    render(<SyncPositionToast visible position={position} onAccept={() => undefined} onDismiss={() => undefined} picture={<i data-testid="moment" />} />);
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(screen.getByTestId('toast-picture').contains(screen.getByTestId('moment'))).toBe(true);
    expect(screen.getByText(/Continue at 42%/)).not.toBeNull();
  });

  it('has no picture box without one', () => {
    render(<SyncPositionToast visible position={position} onAccept={() => undefined} onDismiss={() => undefined} />);
    expect(screen.queryByTestId('toast-picture')).toBeNull();
  });
});
