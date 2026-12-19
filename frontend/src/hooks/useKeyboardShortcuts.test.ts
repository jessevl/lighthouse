/**
 * @file useKeyboardShortcuts.test.ts
 * @description The global keys take a key only when they have something to do with it: on a Settings page the list and story keys are left out, so arrows scroll and Enter presses the focused button, while `,`, `/` and `?` still work.
 */
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';

function press(key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  window.dispatchEvent(event);
  return event;
}

describe('useKeyboardShortcuts', () => {
  it('runs a key that has a handler and takes it from the page', () => {
    const onNextEntry = vi.fn();
    const onOpenSettings = vi.fn();
    renderHook(() => useKeyboardShortcuts({ onNextEntry, onOpenSettings }));
    expect(press('j').defaultPrevented).toBe(true);
    expect(press(',').defaultPrevented).toBe(true);
    expect(onNextEntry).toHaveBeenCalledTimes(1);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('leaves a key without a handler to the page', () => {
    const onOpenSettings = vi.fn();
    renderHook(() => useKeyboardShortcuts({ onOpenSettings }));
    expect(press('ArrowDown').defaultPrevented).toBe(false);
    expect(press('Enter').defaultPrevented).toBe(false);
    expect(press('Escape').defaultPrevented).toBe(false);
    expect(press(',').defaultPrevented).toBe(true);
  });

  it('does nothing while turned off', () => {
    const onOpenSettings = vi.fn();
    renderHook(() => useKeyboardShortcuts({ onOpenSettings, enabled: false }));
    expect(press(',').defaultPrevented).toBe(false);
    expect(onOpenSettings).not.toHaveBeenCalled();
  });
});
