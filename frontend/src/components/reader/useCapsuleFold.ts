/**
 * @file useCapsuleFold.ts
 * @description How far the reader capsules fold, measured from their own room like the story bar, not from the window. The capsule is drawn unfolded, then each fold step (`data-fold` 1, 2, ...) is tried until its buttons fit inside its max width; the stylesheets say what each step hides (labels first, then the title, then zoom). It measures again when the reader is resized and when `deps` (the title, the chapter, the page count) change.
 * Used by: EpubCapsule, ReaderCapsule.
 */
import { useCallback, useLayoutEffect, useState } from 'react';

export function useCapsuleFold(steps: number, deps: readonly unknown[]): { ref: (el: HTMLElement | null) => void; fold: number } {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [fold, setFold] = useState(0);
  const ref = useCallback((node: HTMLElement | null) => setEl(node), []);

  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => {
      let level = 0;
      // eslint-disable-next-line react-hooks/immutability -- the capsule's fold level is written straight to the measured element's data attribute so the next measure sees it before React renders
      el.dataset.fold = '0';
      while (level < steps && el.scrollWidth > el.clientWidth + 1) {
        level += 1;
        el.dataset.fold = String(level);
      }
      setFold(level);
    };
    measure();
    // The room is the reader around the capsule; watching the capsule itself would see its own folds.
    const room = el.parentElement;
    if (!room || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(room);
    return () => observer.disconnect();
  }, [el, steps, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps -- `deps` is the caller's list of what changes the capsule's width

  return { ref, fold };
}
