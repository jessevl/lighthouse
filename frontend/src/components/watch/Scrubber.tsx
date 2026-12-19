/**
 * @file Scrubber.tsx
 * @description Our scrubber: a track with the played part, a tick at each chapter start, and the sponsor segments hatched. Drag or click to seek; hovering shows the time (and the chapter) under the pointer, over the storyboard's picture of that moment when there is one (`preview`, a level of lib/youtube/storyboard), as YouTube's own bar does; the label then stays inside the bar's ends. It is a slider for the keyboard and screen readers (the page's keys do the stepping). `tone="dark"` draws it for the controls over the video.
 * Used by: VideoControls.
 */
import { useRef, useState, type PointerEvent } from 'react';
import { chapterAt, type VideoChapter } from '@/lib/youtube/chapters';
import { clock } from '@/lib/youtube/format';
import { frameAt, frameStyle } from '@/lib/youtube/storyboard';
import type { SponsorSegment, StoryboardLevel } from '@/types/api';

interface ScrubberProps {
  position: number;
  duration: number;
  chapters: readonly VideoChapter[];
  segments: readonly SponsorSegment[];
  onSeek: (sec: number) => void;
  tone?: 'dark';
  /** Storyboard frames to show over the hover label. */
  preview?: StoryboardLevel | null;
}

const PREVIEW_W = 160;

export function Scrubber({ position, duration, chapters, segments, onSeek, tone, preview }: ScrubberProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const pct = (sec: number) => (duration > 0 ? Math.max(0, Math.min(100, (sec / duration) * 100)) : 0);
  const at = (e: PointerEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || r.width === 0 || !(duration > 0)) return 0;
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * duration;
  };
  const shown = drag ?? position;
  const label = drag ?? hover;
  const labelChapter = label != null && chapters.length > 1 ? chapterAt(chapters, label) : null;
  const frame = label != null && preview ? frameAt(preview, label) : null;
  return (
    <div
      ref={ref}
      className="wt-scrub"
      data-tone={tone}
      data-dragging={drag != null || undefined}
      role="slider"
      tabIndex={0}
      aria-label="Position"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(shown)}
      aria-valuetext={`${clock(shown)} of ${clock(duration)}`}
      data-testid="scrubber"
      onPointerDown={(e) => {
        if (!(duration > 0)) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag(at(e));
      }}
      onPointerMove={(e) => {
        if (drag != null) setDrag(at(e));
        else if (e.pointerType === 'mouse') setHover(at(e));
      }}
      onPointerLeave={() => setHover(null)}
      onPointerUp={(e) => {
        if (drag == null) return;
        onSeek(at(e));
        setDrag(null);
      }}
      onPointerCancel={() => setDrag(null)}
      onClick={(e) => e.stopPropagation()}
    >
      <span className="wt-scrub-track">
        <span className="wt-scrub-fill" style={{ width: `${pct(shown)}%` }} />
        {segments.map((s) => (
          <span key={`${s.start}-${s.end}`} className="wt-hatch" style={{ left: `${pct(s.start)}%`, width: `${Math.max(0.4, pct(s.end) - pct(s.start))}%` }} title={`Sponsor, ${clock(s.start)} to ${clock(s.end)}`} />
        ))}
        {chapters
          .filter((c) => c.t > 0)
          .map((c) => (
            <span key={c.t} className="wt-tick" style={{ left: `${pct(c.t)}%` }} />
          ))}
        <span className="wt-scrub-knob" style={{ left: `${pct(shown)}%` }} />
      </span>
      {label != null && duration > 0 ? (
        <span className="wt-scrub-tip" data-frame={frame ? 'true' : undefined} style={{ left: frame ? `clamp(${PREVIEW_W / 2 + 8}px, ${pct(label)}%, calc(100% - ${PREVIEW_W / 2 + 8}px))` : `${pct(label)}%` }} aria-hidden="true">
          {frame && preview ? <span className="wt-scrub-frame" style={{ ...frameStyle(frame), width: PREVIEW_W, aspectRatio: `${preview.width} / ${preview.height}` }} data-testid="scrub-frame" /> : null}
          {labelChapter ? <span>{labelChapter.title}</span> : null}
          <b>{clock(label)}</b>
        </span>
      ) : null}
    </div>
  );
}
