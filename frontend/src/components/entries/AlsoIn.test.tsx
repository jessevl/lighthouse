/**
 * @file AlsoIn.test.tsx
 * @description "Also in" under a folded story: one pill per other source (its short name), each opening its own
 * story, with no AI mark; a narrow row names one and counts the rest.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AlsoIn } from './EntryCard';
import { OPEN_STORY } from '@/lib/also-fold';
import type { Entry } from '@/types/api';

const entry = {
  id: 'e1',
  feed_id: 'nos',
  also: [
    { id: 'e2', feed_id: 'nrc', feed_title: 'NRC - Nieuws', title: 'Explosie in Servië' },
    { id: 'e3', feed_id: 'bbc', feed_title: 'BBC World', title: 'Serbia explosion' },
  ],
} as unknown as Entry;

describe('AlsoIn', () => {
  it('names each source as a pill that opens its story', () => {
    const opened = vi.fn();
    window.addEventListener(OPEN_STORY, ((e: CustomEvent<string>) => opened(e.detail)) as EventListener);
    render(<AlsoIn entry={entry} wide />);
    const pills = screen.getAllByTestId('also-in-source');
    expect(pills.map((p) => p.textContent)).toEqual(['NRC', 'BBC World']);
    expect(pills[0].getAttribute('aria-label')).toBe('NRC: Explosie in Servië');
    expect(screen.getByTestId('also-in').querySelector('[data-ai]')).toBeNull();
    fireEvent.click(pills[1]);
    expect(opened).toHaveBeenLastCalledWith('e3');
  });

  it('names one source on a narrow row and counts the others', () => {
    render(<AlsoIn entry={entry} wide={false} />);
    expect(screen.getAllByTestId('also-in-source')).toHaveLength(1);
    expect(screen.getByText('+1')).toBeTruthy();
  });
});
