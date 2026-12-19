/**
 * @file ErrorScreen.test.tsx
 * @description The error screen: it says what happened and that the edition is safe, focuses its button, shows the unlit lighthouse, and "Try again" lights the lamp for 600 ms before it resets and reloads (at once under reduced motion or e-ink).
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsStore } from '@/stores/settings';
import { ErrorScreen, RELIGHT_MS } from './ErrorScreen';

const invalidate = vi.fn(() => Promise.resolve());
vi.mock('@tanstack/react-router', () => ({ useRouter: () => ({ invalidate }) }));
vi.mock('@/components/ThemeInitializer', () => ({ default: () => null }));
vi.mock('@/components/pictures/LazyPictures', () => ({
  EmptyPicture: ({ scene }: { scene: string }) => <span data-testid="clay" data-scene={scene} />,
}));

const props = (reset: () => void) => ({ error: new Error('boom'), reset, info: undefined });
const reducedMotion = (reduce: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduce && query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));

describe('ErrorScreen', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    invalidate.mockClear();
    reducedMotion(false);
    useSettingsStore.setState({ einkMode: false });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('says it did not load and that the edition is safe, with the lamp out', () => {
    render(<ErrorScreen {...props(vi.fn())} />);
    expect(screen.getByRole('heading', { name: 'That didn’t load.' })).toBeTruthy();
    expect(screen.getByText('Your edition is safe on this device.')).toBeTruthy();
    expect(screen.getByTestId('clay').getAttribute('data-scene')).toBe('lightout');
  });

  it('puts focus on a real Try again button', () => {
    render(<ErrorScreen {...props(vi.fn())} />);
    const button = screen.getByRole('button', { name: 'Try again' });
    expect(button.tagName).toBe('BUTTON');
    expect(document.activeElement).toBe(button);
  });

  it('lights the lamp for 600 ms, then resets and reloads', () => {
    const reset = vi.fn();
    render(<ErrorScreen {...props(reset)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByTestId('clay').getAttribute('data-scene')).toBe('lightlit');
    expect(reset).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(RELIGHT_MS - 1));
    expect(reset).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('retries at once under reduced motion', () => {
    reducedMotion(true);
    const reset = vi.fn();
    render(<ErrorScreen {...props(reset)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('clay').getAttribute('data-scene')).toBe('lightout');
  });

  it('retries at once on e-ink', () => {
    useSettingsStore.setState({ einkMode: true });
    const reset = vi.fn();
    render(<ErrorScreen {...props(reset)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('does not retry after it is gone', () => {
    const reset = vi.fn();
    const { unmount } = render(<ErrorScreen {...props(reset)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    unmount();
    act(() => void vi.advanceTimersByTime(RELIGHT_MS * 2));
    expect(reset).not.toHaveBeenCalled();
  });
});
