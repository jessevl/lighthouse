/**
 * @file swipe.ts
 * @description The pure rules of a row swipe: when a touch becomes a horizontal swipe, and what a finished swipe does. Right past half the row, or a quick fling, marks the story read; left reveals Star and Later; anything else springs back.
 * Used by: SwipeRow.
 */

/** Movement before a touch is judged. */
export const LOCK_PX = 10;
/** The horizontal move must beat the vertical one by this factor, so scrolling and pulling keep their touches. */
export const LOCK_RATIO = 1.5;
/** Width of the two actions a left swipe reveals (Star, Later), 72px each. */
export const ACTION_PX = 72;
export const REVEAL_PX = ACTION_PX * 2;
/** How far the row follows the finger to the right before the read commit. */
export const READ_FOLLOW_PX = 110;
/** A fling this fast (px per ms) commits without crossing half the row. */
export const FLING_VELOCITY = 0.6;
const FLING_MIN_PX = 40;

export type SwipeAxis = 'h' | 'v' | null;
export type SwipeOutcome = 'read' | 'reveal-left' | 'none';

/** 'h' once the touch is clearly sideways, 'v' once it is clearly vertical, null while undecided. */
export function lockAxis(dx: number, dy: number): SwipeAxis {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax > LOCK_PX && ax > LOCK_RATIO * ay) return 'h';
  if (ay > LOCK_PX && ay >= ax / LOCK_RATIO) return 'v';
  return null;
}

/** What a finished swipe does. `velocity` is signed like `dx`, in px per ms. */
export function decideSwipe({ dx, dy, velocity, width }: { dx: number; dy: number; velocity: number; width: number }): SwipeOutcome {
  if (lockAxis(dx, dy) !== 'h') return 'none';
  if (dx > 0) {
    if (dx >= width * 0.5) return 'read';
    if (velocity >= FLING_VELOCITY && dx >= FLING_MIN_PX) return 'read';
    return 'none';
  }
  const left = -dx;
  if (left >= ACTION_PX / 2) return 'reveal-left';
  if (-velocity >= FLING_VELOCITY && left >= FLING_MIN_PX) return 'reveal-left';
  return 'none';
}

/** Where the row sits while the finger is at `dx`, with the row's resting offset `base` (0, or -REVEAL_PX when open). */
export function followOffset(dx: number, base: number): number {
  const x = base + dx;
  if (x > 0) return Math.min(READ_FOLLOW_PX, x);
  return Math.max(-REVEAL_PX - 24, x);
}
