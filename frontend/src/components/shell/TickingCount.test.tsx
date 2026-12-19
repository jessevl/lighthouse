/**
 * @file TickingCount.test.tsx
 * @description The docked bar's count ticks only for the same view: opening another folder shows its number at once.
 */
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TickingCount } from './TickingCount';

describe('TickingCount', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows another view\'s number at once', () => {
    const { container, rerender } = render(<TickingCount text="193 unread · Today" view="Feeds" />);
    rerender(<TickingCount text="40 unread · Today" view="Developers" />);
    expect(container.querySelector('.lh-tick-n')?.textContent).toBe('40');
  });

  it('ticks when the same view changes', () => {
    const { container, rerender } = render(<TickingCount text="40 unread · Today" view="Developers" />);
    rerender(<TickingCount text="30 unread · Today" view="Developers" />);
    expect(container.querySelector('.lh-tick-n')?.textContent).toBe('40');
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(container.querySelector('.lh-tick-n')?.textContent).toBe('30');
  });
});
