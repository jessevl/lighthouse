/**
 * @file useStageLayout.ts
 * @description Measures the stage with one ResizeObserver and publishes its layout: `useStageLayoutObserver` runs in DesktopShell, `useStageLayout()` lets any component read the value.
 * Used by: DesktopShell, SidePanel.
 */
import { useLayoutEffect, useState, type RefObject } from 'react';
import { create } from 'zustand';
import { stageLayoutFor, type StageLayout } from '@/lib/stage-layout';

const useStageLayoutStore = create<{ layout: StageLayout }>(() => ({ layout: 'wide' }));

export function useStageLayout(): StageLayout {
  return useStageLayoutStore((s) => s.layout);
}

/** Tracks the element's width and returns its layout; also publishes it to the store. */
export function useStageLayoutObserver(ref: RefObject<HTMLElement | null>): StageLayout {
  const [layout, setLayout] = useState<StageLayout>(() => useStageLayoutStore.getState().layout);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = (width: number) => {
      const next = stageLayoutFor(width);
      setLayout(next);
      useStageLayoutStore.setState({ layout: next });
    };
    apply(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) apply(box.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return layout;
}
