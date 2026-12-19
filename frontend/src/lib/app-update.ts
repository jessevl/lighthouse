/**
 * @file app-update.ts
 * @description How a running app takes a new version. The service worker (vite-plugin-pwa, generateSW, autoUpdate)
 * installs a new version in the background and takes over at once (skipWaiting, clientsClaim), but a page that is
 * already running keeps the code it started with until it reloads, and its first start after an update is served the
 * previous app shell from the precache. An installed app left in the background could so run the previous
 * version for days after the server was updated. So when
 * a new worker takes control of a page that already had one, the page reloads at a quiet moment: at once in the first
 * seconds after it started (nothing has been done yet), else the next time it is hidden while nothing plays.
 * The first install (no worker before) never reloads.
 * Used by: main.tsx.
 */
import { usePlayerStore } from '@/lib/player/store';

/** The seconds after start in which a reload costs nothing: the person has not done anything yet. */
export const QUIET_START_MS = 15_000;

/** Whether a page with a new version waiting reloads now. */
export function reloadNow(at: { sinceStartMs: number; hidden: boolean; playing: boolean }): boolean {
  if (at.playing) return false;
  return at.hidden || at.sinceStartMs < QUIET_START_MS;
}

/** Watches for a new version taking over this page and reloads it at a quiet moment. Safe without a service worker. */
export function watchAppUpdates(reload: () => void = () => window.location.reload()): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  // The first install also takes control (clientsClaim): that is not an update.
  if (!sw.controller) return;
  const started = performance.now();
  let waiting = false;
  const tryReload = () => {
    if (!waiting) return;
    const at = { sinceStartMs: performance.now() - started, hidden: document.visibilityState === 'hidden', playing: usePlayerStore.getState().playing };
    if (reloadNow(at)) {
      waiting = false;
      reload();
    }
  };
  sw.addEventListener('controllerchange', () => {
    waiting = true;
    tryReload();
  });
  document.addEventListener('visibilitychange', tryReload);
}
