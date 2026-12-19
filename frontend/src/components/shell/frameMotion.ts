/**
 * @file frameMotion.ts
 * @description Whether the desktop frame is moving: the pane docking, tucking or minimising eases the frame's columns over 320 ms. While it moves, surfaces that lay themselves out from their size (Today's pages, the paged reader) wait, and lay out once when it settles, so nothing re-flows on every frame of the ease.
 * `useFrameMotionDriver` (run by DesktopShell) owns the phase: it sets `moving` and `data-moving` on the frame when the docked state changes, and pins the stage's content to the width it will end at (`--lh-stage-target`, `--lh-stage-full`; shell.css), so the card's edge eases over content that does not reflow. It ends on the frame's `transitionend`, with a fallback timer. Reduced motion and e-ink snap: no phase.
 * The phase must begin before the commit's first layout, or the stage lays out at its old width and then again pinned: `FrameMotionDriver` is rendered first in the frame so its layout effect runs before the sibling subtrees' (which measure), and it reads styles only, never layout (the sizes come from the viewport width and custom properties).
 * Used by: DesktopShell (renders `FrameMotionDriver`), EditionView, the paged reader (read `useFrameMoving()` or `isFrameMoving()`).
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { create } from 'zustand';

interface FrameMotionState {
  moving: boolean;
  setMoving: (moving: boolean) => void;
}

export const useFrameMotionStore = create<FrameMotionState>()((set) => ({
  moving: false,
  setMoving: (moving) => set({ moving }),
}));

export const useFrameMoving = () => useFrameMotionStore((s) => s.moving);
export const isFrameMoving = () => useFrameMotionStore.getState().moving;

/** The ease is 320 ms (shell.css); a transitionend that never comes (nothing to ease) must not leave the phase on. */
const FALLBACK_MS = 400;

const px = (value: string) => Number.parseFloat(value) || 0;

/** Whether the frame snaps instead of easing (reduced motion, e-ink). */
export function snaps(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('theme-eink');
}

/** Renders nothing: it exists so the phase starts in a layout effect that runs ahead of the stage's own. */
export function FrameMotionDriver({ frameRef, stageRef, docked }: { frameRef: RefObject<HTMLElement | null>; stageRef: RefObject<HTMLElement | null>; docked: boolean }): null {
  useFrameMotionDriver(frameRef, stageRef, docked);
  return null;
}

/**
 * Runs the moving phase when `docked` changes (not on mount). Reads styles only (no layout): the frame is `100vw` wide, the rail and pane columns are heading for the `--lh-side-w` custom property (not itself transitioned), and a docked side panel's width is its `--lh-panel-w`.
 */
export function useFrameMotionDriver(frameRef: RefObject<HTMLElement | null>, stageRef: RefObject<HTMLElement | null>, docked: boolean): void {
  const previous = useRef<boolean | null>(null);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const stage = stageRef.current;
    const was = previous.current;
    previous.current = docked;
    if (was === null || was === docked || !frame || !stage || snaps()) return;

    const frameStyle = getComputedStyle(frame);
    const stageStyle = getComputedStyle(stage);
    // A floating side panel (not wide) takes no room from the stage.
    const panel = stage.querySelector('.lh-side-panel');
    const panelStyle = panel ? getComputedStyle(panel) : null;
    const panelWidth = panelStyle && panelStyle.position !== 'absolute' ? px(panelStyle.getPropertyValue('--lh-panel-w')) : 0;
    const inner = window.innerWidth - px(frameStyle.paddingLeft) - px(frameStyle.paddingRight);
    const side = px(frameStyle.getPropertyValue('--lh-side-w'));
    const card = inner - side - px(frameStyle.columnGap) - px(stageStyle.borderLeftWidth) - px(stageStyle.borderRightWidth);
    frame.style.setProperty('--lh-stage-full', `${card}px`);
    frame.style.setProperty('--lh-stage-target', `${card - panelWidth}px`);
    frame.setAttribute('data-moving', '');
    useFrameMotionStore.getState().setMoving(true);

    const end = () => {
      clearTimeout(timer);
      frame.removeEventListener('transitionend', onEnd);
      frame.removeAttribute('data-moving');
      frame.style.removeProperty('--lh-stage-full');
      frame.style.removeProperty('--lh-stage-target');
      useFrameMotionStore.getState().setMoving(false);
    };
    const onEnd = (event: TransitionEvent) => {
      if (event.target === frame && event.propertyName === 'grid-template-columns') end();
    };
    frame.addEventListener('transitionend', onEnd);
    const timer = setTimeout(end, FALLBACK_MS);
    return end;
  }, [frameRef, stageRef, docked]);
}
