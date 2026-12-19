/**
 * @file ReadingPills.test.tsx
 * @description The four count pills of Reading now: what each says, where each leads, the goal editor under the goal pill, and the week card that opens from its pill.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ReadingPills } from './ReadingPills';

const props = () => ({
  yearlyGoal: 12,
  finishedThisYear: 1,
  totalBooks: 8,
  highlightsCount: 3,
  onSetGoal: vi.fn(),
  onOpenLibrary: vi.fn(),
  onOpenHighlights: vi.fn(),
});

describe('ReadingPills', () => {
  it('says the goal, the library, the highlights and the week', () => {
    render(<ReadingPills {...props()} />);
    expect(screen.getByTestId('goal-tile').textContent).toBe('1 of 12 this year');
    expect(screen.getByRole('button', { name: /8 in the library/ })).not.toBeNull();
    expect(screen.getByRole('button', { name: /3 highlights/ })).not.toBeNull();
    expect(screen.getByRole('button', { name: /This week/ })).not.toBeNull();
  });

  it('opens the library and the highlights', () => {
    const p = props();
    render(<ReadingPills {...p} />);
    fireEvent.click(screen.getByRole('button', { name: /in the library/ }));
    fireEvent.click(screen.getByRole('button', { name: /highlights/ }));
    expect(p.onOpenLibrary).toHaveBeenCalledOnce();
    expect(p.onOpenHighlights).toHaveBeenCalledOnce();
  });

  it('edits the goal in a popover and saves it with Enter', () => {
    const p = props();
    render(<ReadingPills {...p} />);
    fireEvent.click(screen.getByTestId('goal-tile'));
    const input = screen.getByLabelText('Books per year');
    fireEvent.change(input, { target: { value: '20' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(p.onSetGoal).toHaveBeenCalledWith(20);
    expect(screen.queryByRole('dialog', { name: 'Yearly goal' })).toBeNull();
  });

  it('asks for a goal when there is none, and shows the week card only when its pill is pressed', () => {
    render(<ReadingPills {...props()} yearlyGoal={0} />);
    expect(screen.getByTestId('goal-tile').textContent).toBe('Set a yearly goal');
    expect(screen.queryByTestId('reading-week-card')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /This week/ }));
    expect(screen.getByTestId('reading-week-card')).not.toBeNull();
  });
});
