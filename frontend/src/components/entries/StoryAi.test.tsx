/**
 * @file StoryAi.test.tsx
 * @description A long read's AI summary at the top of the story: its one sentence and its three points, both shown on
 * every visit; the chevron folds the points away and keeps the sentence, and opens them again.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StorySummary } from './StoryAi';
import { useAiStore } from '@/stores/ai';
import type { AiStatus, Entry } from '@/types/api';

const entry = {
  id: 'e1',
  title: 'A long read',
  ai: { dek: 'The one-line dek.', points: ['First point.', 'Second point.', 'Third point.'], lang: 'en', topics: [], model: 'Qwen3.5-4B' },
} as unknown as Entry;

describe('StorySummary', () => {
  beforeEach(() => {
    localStorage.clear();
    useAiStore.setState({ status: { show: { summary: true }, can: { summary: true } } as unknown as AiStatus });
  });
  afterEach(() => useAiStore.setState({ status: null }));

  it('shows the sentence and the three points', () => {
    render(<StorySummary entry={entry} />);
    expect(screen.getByText('The one-line dek.')).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['First point.', 'Second point.', 'Third point.']);
    expect(screen.getByTestId('story-summary-toggle').getAttribute('aria-expanded')).toBe('true');
  });

  it('folds the points away and keeps the sentence, then opens them again', () => {
    render(<StorySummary entry={entry} />);
    const toggle = screen.getByTestId('story-summary-toggle');
    fireEvent.click(toggle);
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.getByText('The one-line dek.')).toBeTruthy();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('3 points');
    fireEvent.click(toggle);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('opens again on the next story', () => {
    const { rerender } = render(<StorySummary entry={entry} />);
    fireEvent.click(screen.getByTestId('story-summary-toggle'));
    rerender(<StorySummary entry={{ ...entry, id: 'e2' } as Entry} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });
});
