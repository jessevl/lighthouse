/**
 * @file CaptionLayer.tsx
 * @description The video's captions drawn by us: the cue showing at the playback position, in a pill at the bottom centre of the picture, lifted above our control bar while the bar shows (measured from the bar itself, so full screen's extra line counts) and back near the bottom edge when it hides. YouTube's own caption line stays unloaded while this layer has the cues (lib/youtube/engine), because the IFrame API cannot move it off our bar. It is never hit by the pointer, so a click still plays or pauses. Plain text only (cue text is set as a text node).
 * Used by: components/watch/VideoHost.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { cueAt } from '@/lib/youtube/captions';
import { useVideoStore } from '@/lib/youtube/store';

export function CaptionLayer({ active }: { active: boolean }) {
  const cues = useVideoStore((s) => s.captionCues);
  const state = useVideoStore((s) => s.captionState);
  const position = useVideoStore((s) => s.position);
  const fullscreen = useVideoStore((s) => s.fullscreen);
  const ref = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState(0);
  const cue = state === 'ours' ? cueAt(cues, position) : null;

  // The visible controls start about 36 px below the bar's own top (the rest of its height is the scrim).
  useLayoutEffect(() => {
    const bar = ref.current?.parentElement?.querySelector<HTMLElement>('.wt-vc');
    setLift(active && bar ? Math.max(0, bar.offsetHeight - 36) : 0);
  }, [active, fullscreen, cue?.t]);

  if (!cue) return null;
  return (
    <div ref={ref} className="wt-cc" data-testid="video-caption" style={{ bottom: `${lift + 14}px` }}>
      <span className="wt-cc-line">{cue.t}</span>
    </div>
  );
}
