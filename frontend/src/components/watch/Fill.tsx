/**
 * @file Fill.tsx
 * @description The two covers that hide YouTube's own marks on the picture, painted with the video's own picture instead of black: the veil (the strips where YouTube draws its title card and bottom row in the first seconds, and its suggestions while paused) and the paid-promotion cover (the notice's box at the top left, 332 × 46 px measured on the embed at every width, 61 px when a translation takes three lines on a phone: the box is that tall only when the browser's language is not English). Both show the storyboard frame of the moment (the one the scrubber and the lights use), blown up to the frame's size, slightly blurred (the nearest frame in time, since frames can be 10 s apart) and clipped to the strip or the box; without a storyboard they fall back to the video's still, and in e-ink to the paper. The notice is at 12 px from the edges, so the box is 4 px larger on each side, never more.
 * Used by: components/watch/VideoHost.
 */
import { useEffect, type CSSProperties } from 'react';
import { videoIdOf } from '@/lib/youtube/engine';
import { useVideoStore } from '@/lib/youtube/store';
import { frameAt, frameStyle, levelFor } from '@/lib/youtube/storyboard';
import { useStoryboard } from './useStoryboard';

const cssUrl = (u: string) => `url("${u.replace(/["\\\n]/g, '')}")`;

/** The background that shows what the picture holds at this moment: the storyboard's frame, else the still; undefined while none is known. Only follows the playhead while `needed`. */
function useFill(needed: boolean, stillSrc: string): CSSProperties | undefined {
  const entry = useVideoStore((s) => s.entry);
  const position = useVideoStore((s) => (needed ? Math.floor(s.position) : 0));
  const board = useStoryboard(entry ? videoIdOf(entry) : null);
  const level = levelFor(board?.levels, 320);
  // Frames can be 10 s apart: the nearest one, not the last one passed, is the best guess of the picture now.
  const frame = needed && level ? frameAt(level, position + level.interval_ms / 2000) : null;
  const sheet = frame?.sheet;
  // The sheet is fetched ahead, so the box never shows the screen colour between frames.
  useEffect(() => {
    if (!needed || !sheet) return;
    const img = new Image();
    img.src = sheet;
  }, [needed, sheet]);
  if (frame) return frameStyle(frame);
  if (stillSrc) return { backgroundImage: cssUrl(stillSrc), backgroundSize: 'cover', backgroundPosition: 'center' };
  return undefined;
}

export function Veil({ shown, bottom, stillSrc }: { shown: boolean; bottom: boolean; stillSrc: string }) {
  const fill = useFill(shown, stillSrc);
  return <span className="wt-veil" data-shown={shown || undefined} data-bottom={bottom || undefined} style={fill} aria-hidden="true" />;
}

/** Other languages wrap the notice to a third line on a narrow frame (measured in Dutch: 61 px high against 46). */
const longText = typeof navigator !== 'undefined' && !/^en\b/i.test(navigator.language || 'en');

export function PromoCover({ shown, stillSrc }: { shown: boolean; stillSrc: string }) {
  const fill = useFill(shown, stillSrc);
  return (
    <span className="wt-promo-cover" data-shown={shown || undefined} data-long={longText || undefined} aria-hidden="true">
      <span className="wt-promo-fill" style={fill} />
    </span>
  );
}
