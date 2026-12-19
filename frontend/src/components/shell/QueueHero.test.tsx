import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { QueueHero } from './QueueHero';

const base = { testId: 'h', ariaLabel: 'Up next', phone: false, art: null, kicker: 'Next up', title: 'A', fraction: null, summaryTestId: 's' } as const;

describe('QueueHero arrival mark', () => {
  it('shows Now playing when another item takes the hero while playing, not at mount', () => {
    const { rerender } = render(<QueueHero {...base} playing arriveKey="a" />);
    expect(screen.queryByText('Now playing')).toBeNull();
    rerender(<QueueHero {...base} playing arriveKey="b" />);
    expect(screen.getByText('Now playing')).toBeTruthy();
  });
  it('shows no mark when nothing plays', () => {
    const { rerender } = render(<QueueHero {...base} playing={false} arriveKey="a" />);
    rerender(<QueueHero {...base} playing={false} arriveKey="b" />);
    expect(screen.queryByText('Now playing')).toBeNull();
  });
});
