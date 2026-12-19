/**
 * @file usePreloadSections.ts
 * @description Fetches the Books, Listen and Watch chunks once the first paint is done and the browser is idle, one chunk per idle turn.
 * Used by: routes/_app.tsx.
 */
import { useEffect } from 'react';
import { load } from '@/components/shell/sectionChunks';

export function usePreloadSections(): void {
  useEffect(() => {
    const queue = [load.listen, load.watch, load.books];
    let id = 0;
    const idle = (fn: () => void): number =>
      typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 3000 }) : window.setTimeout(fn, 800);
    const next = (): void => {
      const run = queue.shift();
      if (!run) return;
      void run().catch(() => undefined);
      id = idle(next);
    };
    id = idle(next);
    return () => {
      if (typeof cancelIdleCallback === 'function') cancelIdleCallback(id);
      else window.clearTimeout(id);
    };
  }, []);
}
