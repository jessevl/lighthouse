/**
 * @file TranscriptPanel.tsx
 * @description The Transcript tab of Now playing (a desktop column, a chip in the phone sheet): the episode's lines with the one being spoken lit and followed, a tap on a line seeks there (only the lines around the lit one are built; the rest are spacers that fill in as you scroll, see transcriptWindow), and a search inside the transcript that steps through the matches. Following pauses when you scroll yourself and comes back with "Follow". A transcript without times (some HTML ones) is read, not followed. Shown only for an episode that has one; the caller decides.
 * Used by: NowPlaying, NowPlayingSheet.
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { growRange, initialRange, ROW_GUESS, type LineRange } from './transcriptWindow';
import { LineIcon } from '@/icons/LineIcon';
import { play, seekTo, usePlayerState } from '@/lib/player/api';
import { activeLine, isTimed, matchLines, useTranscript } from '@/lib/player/transcript';
import { formatClock } from '@/lib/listen-passages';
import type { TranscriptSegment } from '@/types/api';

interface LineProps {
  line: TranscriptSegment;
  index: number;
  on: boolean;
  hit: boolean;
  focus: boolean;
  timed: boolean;
  showSpeaker: boolean;
}

const Line = memo(function Line({ line, index, on, hit, focus, timed, showSpeaker }: LineProps) {
  const seekable = timed && line.t >= 0;
  return (
    <div className="lh-xt-row" data-index={index}>
      {showSpeaker && line.speaker ? <div className="lh-xt-speaker">{line.speaker}</div> : null}
      {seekable ? (
        <button
          type="button"
          className="lh-xt-line"
          data-on={on ? 'true' : undefined}
          data-hit={hit ? 'true' : undefined}
          data-focus={focus ? 'true' : undefined}
          aria-current={on ? 'true' : undefined}
          aria-label={`${formatClock(line.t)}: ${line.text}`}
          onClick={() => {
            seekTo(line.t);
            play();
          }}
        >
          <span className="lh-xt-time" aria-hidden="true">{formatClock(line.t)}</span>
          <span className="lh-xt-text">{line.text}</span>
        </button>
      ) : (
        <p className="lh-xt-line lh-xt-plain" data-hit={hit ? 'true' : undefined} data-focus={focus ? 'true' : undefined}>
          <span className="lh-xt-text">{line.text}</span>
        </p>
      )}
    </div>
  );
});

export function TranscriptPanel() {
  const player = usePlayerState();
  const { status, segments } = useTranscript(player.entry);
  const timed = useMemo(() => isTimed(segments), [segments]);
  const current = timed ? activeLine(segments, player.position) : -1;
  const [query, setQuery] = useState('');
  const [step, setStep] = useState(0);
  const [following, setFollowing] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  /** When the panel last moved itself: a scroll event soon after is ours, not yours. */
  const movedAt = useRef(0);
  const matches = useMemo(() => matchLines(segments, query), [segments, query]);
  const hits = useMemo(() => new Set(matches), [matches]);
  const focused = matches.length > 0 ? matches[((step % matches.length) + matches.length) % matches.length] : -1;
  // Only the lines around the lit one (and the focused match) are in the page; the rest are spacers of the same estimated height,
  // and scrolling toward either end brings more in. A transcript of 1,600 lines is never built whole (it held the thread for 60-80 ms).
  const [reach, setReach] = useState<LineRange | null>(null);
  const range = useMemo(
    () => growRange(reach ?? initialRange(segments.length, timed ? current : -1), segments.length, [following && !query ? current : -1, focused]),
    [reach, segments.length, timed, current, following, query, focused],
  );
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = box.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          setReach((r) => {
            const now = r ?? range;
            return e.target === top.current ? { lo: Math.max(0, now.lo - 100), hi: now.hi } : { lo: now.lo, hi: Math.min(segments.length, now.hi + 100) };
          });
        }
      },
      { root, rootMargin: '600px 0px' },
    );
    if (top.current) io.observe(top.current);
    if (bottom.current) io.observe(bottom.current);
    return () => io.disconnect();
  }, [range, segments.length]);

  const reveal = (index: number, center: boolean) => {
    const el = box.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    const root = box.current;
    if (!el || !root) return;
    movedAt.current = performance.now();
    root.scrollTop = center ? el.offsetTop - root.clientHeight / 2 + el.offsetHeight / 2 : el.offsetTop - 12;
  };

  // The lit line is followed unless you scrolled away or are searching.
  useEffect(() => {
    if (following && current >= 0 && !query) reveal(current, true);
  }, [current, following, query]);
  useEffect(() => {
    if (focused >= 0) reveal(focused, true);
  }, [focused]);

  if (status === 'loading') {
    return (
      <div className="lh-xt" data-testid="transcript" aria-busy="true">
        <div className="lh-xt-skel" aria-label="Loading the transcript" role="status">
          {[88, 96, 72, 92, 64].map((w, i) => <i key={i} style={{ width: `${w}%` }} />)}
        </div>
      </div>
    );
  }
  if (status === 'failed') return <p className="lh-np-empty" data-testid="transcript">The transcript could not be loaded.</p>;
  if (segments.length === 0) return <p className="lh-np-empty" data-testid="transcript">This transcript is empty.</p>;

  return (
    <div className="lh-xt" data-testid="transcript">
      <form
        className="lh-xt-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (matches.length > 0) setStep((n) => n + 1);
        }}
      >
        <LineIcon name="search" size={15} inherit />
        <input
          type="search"
          value={query}
          placeholder="Search the transcript"
          aria-label="Search the transcript"
          data-testid="transcript-search"
          onChange={(e) => {
            setQuery(e.target.value);
            setStep(0);
          }}
          onKeyDown={(e) => e.stopPropagation()}
        />
        {query ? (
          <span className="lh-xt-count" aria-live="polite" data-testid="transcript-count">
            {matches.length === 0 ? 'No matches' : `${(((step % matches.length) + matches.length) % matches.length) + 1} of ${matches.length}`}
          </span>
        ) : null}
        {matches.length > 1 ? (
          <>
            <button type="button" className="lh-xt-nav" aria-label="Previous match" onClick={() => setStep((n) => n - 1)}>
              <LineIcon name="chevup" size={14} inherit />
            </button>
            <button type="button" className="lh-xt-nav" aria-label="Next match" onClick={() => setStep((n) => n + 1)}>
              <LineIcon name="chevdown" size={14} inherit />
            </button>
          </>
        ) : null}
      </form>
      <div
        className="lh-xt-lines"
        ref={box}
        onScroll={() => {
          if (performance.now() - movedAt.current > 200 && following && timed) setFollowing(false);
        }}
      >
        {range.lo > 0 ? <div ref={top} className="lh-xt-gap" style={{ height: range.lo * ROW_GUESS }} aria-hidden="true" /> : null}
        {segments.slice(range.lo, range.hi).map((line, k) => {
          const i = range.lo + k;
          return <Line key={i} line={line} index={i} on={i === current} hit={hits.has(i)} focus={i === focused} timed={timed} showSpeaker={i === 0 || segments[i - 1].speaker !== line.speaker} />;
        })}
        {range.hi < segments.length ? <div ref={bottom} className="lh-xt-gap" style={{ height: (segments.length - range.hi) * ROW_GUESS }} aria-hidden="true" /> : null}
      </div>
      {timed && !following && !query ? (
        <button type="button" className="lh-xt-follow" data-testid="transcript-follow" onClick={() => setFollowing(true)}>
          Follow
        </button>
      ) : null}
    </div>
  );
}
