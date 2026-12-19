import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BINDING_SHOW_AFTER_MS, BindingScene } from './BindingScene';

vi.mock('@/components/pictures/LazyPictures', () => ({ BundlePicture: ({ kind }: { kind: string }) => <i data-testid="bundle" data-kind={kind} /> }));

describe('the binding scene', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows nothing for a bind that ends within 400 ms, then the bundle and its words', () => {
    render(<BindingScene kind="evening" />);
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByTestId('bundle')).toBeNull();
    act(() => vi.advanceTimersByTime(BINDING_SHOW_AFTER_MS - 1));
    expect(screen.queryByTestId('bundle')).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByTestId('bundle').getAttribute('data-kind')).toBe('evening');
    expect(screen.getByText("Binding this evening's edition…")).toBeTruthy();
  });

  it('names the weekend edition', () => {
    render(<BindingScene kind="weekend" />);
    act(() => vi.advanceTimersByTime(BINDING_SHOW_AFTER_MS));
    expect(screen.getByText('Binding the weekend edition…')).toBeTruthy();
  });
});
