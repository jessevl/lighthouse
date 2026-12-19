/**
 * @file fullscreen.ts
 * @description Full screen for the video layer (the element with `data-video-host`). Browsers that cannot make a plain element full screen (iPhone Safari) simply stay as they are; the phone turns to landscape instead.
 * Used by: components/watch (video page keys and button, VideoHost).
 */

const host = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-video-host]');

/** Enter or leave full screen. Returns whether a change was asked for. */
export function toggleFullscreen(): boolean {
  try {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return true;
    }
    const el = host();
    if (el?.requestFullscreen) {
      void el.requestFullscreen().catch(() => undefined);
      return true;
    }
  } catch {
    /* not available here */
  }
  return false;
}
