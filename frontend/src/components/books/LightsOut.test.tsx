/**
 * @file LightsOut.test.tsx
 * @description Lights out as a full screen: it shows from the set time, snoozes on Escape and on "Ten more minutes", and "Close the book" says goodnight, puts the lamp out and only then closes (sooner under e-ink). The picture is replaced by a recorder, because jsdom has no 2D context.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsStore } from '@/stores/settings';
import { GOODNIGHT_STILL_MS, LAMP_OUT_MS, LightsOut } from './LightsOut';

const lamp = vi.fn();
vi.mock('@/components/pictures/LazyPictures', () => ({
  LightsOutPicture: ({ closedAt }: { closedAt: number | null }) => {
    lamp(closedAt);
    return <canvas data-testid="night" />;
  },
}));

describe('LightsOut', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-30T23:30:00'));
    lamp.mockClear();
    useSettingsStore.setState({ lightsOutTime: '23:00', einkMode: false });
  });
  afterEach(() => {
    vi.useRealTimers();
    useSettingsStore.setState({ lightsOutTime: null, einkMode: false });
  });

  it('shows nothing before the set time', () => {
    vi.setSystemTime(new Date('2026-10-30T20:00:00'));
    const { container } = render(<LightsOut onClose={() => undefined} />);
    expect(container.firstChild).toBeNull();
  });

  it('is a night dialog with the picture and the words, in a dark wrapper', () => {
    render(<LightsOut onClose={() => undefined} />);
    expect(screen.getByRole('dialog').classList.contains('dark')).toBe(true);
    expect(screen.getByTestId('night')).not.toBeNull();
    expect(screen.getByRole('heading', { name: "It's 23:30. Lights out." })).not.toBeNull();
    expect(lamp).toHaveBeenLastCalledWith(null);
  });

  it('leaves the dark wrapper off under e-ink', () => {
    useSettingsStore.setState({ einkMode: true });
    render(<LightsOut onClose={() => undefined} />);
    expect(screen.getByRole('dialog').classList.contains('dark')).toBe(false);
  });

  it('puts the lamp out, says goodnight and then closes the book', () => {
    const onClose = vi.fn();
    render(<LightsOut onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close the book' }));
    expect(screen.getByRole('heading', { name: 'Goodnight.' })).not.toBeNull();
    expect(lamp).toHaveBeenLastCalledWith(expect.any(Number));
    act(() => {
      vi.advanceTimersByTime(LAMP_OUT_MS - 10);
    });
    expect(onClose).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes sooner when the lamp goes out at once (e-ink)', () => {
    useSettingsStore.setState({ einkMode: true });
    const onClose = vi.fn();
    render(<LightsOut onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close the book' }));
    act(() => {
      vi.advanceTimersByTime(GOODNIGHT_STILL_MS + 10);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Escape and "Ten more minutes" both snooze', () => {
    render(<LightsOut onClose={() => undefined} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('"Ten more minutes" hides the dialog', () => {
    render(<LightsOut onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ten more minutes' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps Tab inside the dialog', () => {
    render(<LightsOut onClose={() => undefined} />);
    const close = screen.getByRole('button', { name: 'Close the book' });
    close.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ten more minutes' }));
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(close);
  });
});
