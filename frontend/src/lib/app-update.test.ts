/**
 * @file app-update.test.ts
 * @description When a running page takes a new version (lib/app-update).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QUIET_START_MS, reloadNow, watchAppUpdates } from './app-update';
import { usePlayerStore } from '@/lib/player/store';

function fakeServiceWorker(controller: object | null) {
  const target = new EventTarget();
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: Object.assign(target, { controller }) });
  return target;
}

describe('app update', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'serviceWorker');
    usePlayerStore.setState({ playing: false });
  });

  it('reloads at once just after start, later only when hidden, never while something plays', () => {
    expect(reloadNow({ sinceStartMs: 2_000, hidden: false, playing: false })).toBe(true);
    expect(reloadNow({ sinceStartMs: QUIET_START_MS + 1, hidden: false, playing: false })).toBe(false);
    expect(reloadNow({ sinceStartMs: QUIET_START_MS + 1, hidden: true, playing: false })).toBe(true);
    expect(reloadNow({ sinceStartMs: 2_000, hidden: true, playing: true })).toBe(false);
  });

  it('reloads when a new worker takes over a page that had one', () => {
    const sw = fakeServiceWorker({});
    const reload = vi.fn();
    watchAppUpdates(reload);
    sw.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('waits for the story being read aloud, then reloads when the app is put away', () => {
    const sw = fakeServiceWorker({});
    const reload = vi.fn();
    usePlayerStore.setState({ playing: true });
    watchAppUpdates(reload);
    sw.dispatchEvent(new Event('controllerchange'));
    expect(reload).not.toHaveBeenCalled();
    usePlayerStore.setState({ playing: false });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'visibilityState');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload on the first install', () => {
    const sw = fakeServiceWorker(null);
    const reload = vi.fn();
    watchAppUpdates(reload);
    sw.dispatchEvent(new Event('controllerchange'));
    expect(reload).not.toHaveBeenCalled();
  });
});
