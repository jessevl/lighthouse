/**
 * @file EmptyState.test.tsx
 * @description The shared empty state: every picture is hidden from screen readers, the title, sentence and buttons show,
 * gradient ids are unique per instance, hover replays the motion only after it has rested, and a scene swaps the SVG picture for a clay object.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmptyButton, EmptyState, type EmptyKind } from './EmptyState';

// The clay chunk is not loaded in these tests; the box that would hold the canvas is enough.
vi.mock('@/components/pictures/LazyPictures', () => ({
  EmptyPicture: ({ scene, wake }: { scene: string; wake?: number }) => <span data-testid="clay" data-scene={scene} data-wake={wake} />,
}));

const KINDS: EmptyKind[] = ['caughtUp', 'readLater', 'follow', 'library', 'search', 'offline', 'feed', 'discussion', 'queue', 'highlights'];

describe('EmptyState', () => {
  afterEach(() => vi.useRealTimers());

  it.each(KINDS)('draws the %s picture hidden from screen readers', (kind) => {
    const { container } = render(<EmptyState kind={kind} title="T" testId="e" />);
    const svg = container.querySelector('svg.es-art');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.querySelectorAll('path, circle, rect').length).toBeGreaterThan(1);
    expect(screen.getByTestId('e').getAttribute('data-empty-kind')).toBe(kind);
  });

  it('shows the title, the sentence and the buttons', () => {
    render(
      <EmptyState kind="follow" title="Follow your first site" actions={<EmptyButton primary>Follow a site</EmptyButton>}>
        Paste an address.
      </EmptyState>,
    );
    expect(screen.getByRole('heading', { name: 'Follow your first site' })).toBeTruthy();
    expect(screen.getByText('Paste an address.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Follow a site' }).className).toContain('es-cta');
  });

  it('is full by default and compact for row kinds, without an accent', () => {
    const { container } = render(
      <>
        <EmptyState kind="readLater" title="A" testId="f" />
        <EmptyState kind="queue" title="B" testId="c" />
      </>,
    );
    expect(screen.getByTestId('f').getAttribute('data-empty-size')).toBe('full');
    expect(screen.getByTestId('c').getAttribute('data-empty-size')).toBe('compact');
    expect(container.querySelectorAll('.es-acc')).toHaveLength(1);
  });

  it('gives each instance its own gradient ids', () => {
    const { container } = render(
      <>
        <EmptyState kind="follow" title="A" />
        <EmptyState kind="follow" title="B" />
      </>,
    );
    const ids = [...container.querySelectorAll('linearGradient')].map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('replays on hover only after the motion has rested', () => {
    vi.useFakeTimers();
    const { container } = render(<EmptyState kind="readLater" title="A" testId="r" />);
    const first = container.querySelector('.es-pic');
    fireEvent.pointerEnter(screen.getByTestId('r'));
    expect(container.querySelector('.es-pic')).toBe(first);
    vi.advanceTimersByTime(15000);
    fireEvent.pointerEnter(screen.getByTestId('r'));
    expect(container.querySelector('.es-pic')).not.toBe(first);
  });

  describe('with a scene', () => {
    it('draws the clay object in its own box and none of the SVG picture', () => {
      const { container } = render(<EmptyState kind="readLater" scene="armchair" title="A" testId="s" />);
      expect(screen.getByTestId('clay').getAttribute('data-scene')).toBe('armchair');
      expect(container.querySelector('.es-pic-clay')).not.toBeNull();
      expect(container.querySelector('.es-art, .es-shadow, .es-acc, .es-mark')).toBeNull();
    });

    it('does not use up the caught-up beam, which only the SVG mark plays', () => {
      const { container } = render(<EmptyState kind="caughtUp" scene="folded" title="A" />);
      expect(container.querySelector('.es-beam')).toBeNull();
      expect(container.querySelector('.es-mark')).toBeNull();
    });

    it('wakes the object when the card is hovered after it has rested, without remounting it', () => {
      vi.useFakeTimers();
      render(<EmptyState kind="queue" scene="radio" title="A" testId="r" />);
      const box = screen.getByTestId('clay');
      expect(box.getAttribute('data-wake')).toBe('0');
      vi.advanceTimersByTime(15000);
      fireEvent.pointerEnter(screen.getByTestId('r'));
      expect(screen.getByTestId('clay')).toBe(box);
      expect(box.getAttribute('data-wake')).toBe('1');
    });

    it('is the 88x64 compact slot for a row kind', () => {
      render(<EmptyState kind="discussion" scene="chairs" title="A" testId="c" />);
      expect(screen.getByTestId('c').getAttribute('data-empty-size')).toBe('compact');
      expect(screen.getByTestId('clay')).toBeTruthy();
    });
  });
});
