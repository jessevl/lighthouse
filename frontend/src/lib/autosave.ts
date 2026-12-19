/**
 * @file autosave.ts
 * @description Settings that live on the server save themselves: each change is merged into one pending patch and
 * sent after `delay` ms of quiet (text and number inputs), or at once (switches and segments). A failed save keeps
 * its patch so "Retry" can send it again; a change made while a save is in flight is sent right after it.
 * Pure (no React) so it can be tested with fake timers; components use it through useServerSettings.
 */

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface AutoSaverOptions {
  save: (patch: Record<string, unknown>) => Promise<void>;
  onStatus: (status: SaveStatus, error?: string) => void;
  /** Quiet time before a debounced change is sent. */
  delay?: number;
  /** How long "Saved" stays before returning to idle. */
  savedFor?: number;
}

export interface AutoSaver {
  /** Queue a change. `immediate` sends the pending patch now instead of waiting for the quiet period. */
  queue(patch: Record<string, unknown>, immediate?: boolean): void;
  /** Send whatever is pending now (also used when the dialog closes). */
  flush(): Promise<void>;
  /** Send the patch that failed last time (plus anything queued since). */
  retry(): Promise<void>;
  dispose(): void;
}

export function createAutoSaver({ save, onStatus, delay = 600, savedFor = 2000 }: AutoSaverOptions): AutoSaver {
  let pending: Record<string, unknown> = {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  let savedTimer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;
  let disposed = false;
  let failed = false;

  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const run = async (): Promise<void> => {
    clearTimer();
    if (inFlight) {
      await inFlight;
      if (Object.keys(pending).length === 0) return;
    }
    const patch = pending;
    if (Object.keys(patch).length === 0) return;
    pending = {};
    if (savedTimer) clearTimeout(savedTimer);
    onStatus('saving');
    inFlight = (async () => {
      try {
        await save(patch);
        failed = false;
        if (disposed) return;
        // A change made during the save keeps the status at "saving" until it goes out too.
        if (Object.keys(pending).length === 0) {
          onStatus('saved');
          savedTimer = setTimeout(() => onStatus('idle'), savedFor);
        }
      } catch (err) {
        // Keep the failed patch under anything newer, so a newer value for the same key wins.
        pending = { ...patch, ...pending };
        failed = true;
        if (!disposed) onStatus('error', err instanceof Error ? err.message : 'Failed to save');
      }
    })();
    try {
      await inFlight;
    } finally {
      inFlight = null;
    }
    if (!disposed && !failed && Object.keys(pending).length > 0 && !timer) await run();
  };

  return {
    queue(patch, immediate = false) {
      pending = { ...pending, ...patch };
      clearTimer();
      if (immediate) void run();
      else timer = setTimeout(() => void run(), delay);
    },
    flush: run,
    retry: run,
    dispose() {
      disposed = true;
      clearTimer();
      if (savedTimer) clearTimeout(savedTimer);
    },
  };
}
