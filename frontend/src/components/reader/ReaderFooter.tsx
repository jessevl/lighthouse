/**
 * @file ReaderFooter.tsx
 * @description The progress line under a reader, in two skins. `epub` (the default): the page label on the left, a 3px track with a coral fill and a
 * tick per section, the time left on the right, floating over the page. `line`: the same content drawn as the shared FootLine,
 * 36 px with a hairline, 12 px ink-2, an ink fill, in flow under the page ("Pages 3–4 of 9", the track, "4 min left"). A tick with `onGo` is a button: hover or focus names the section in an ink tooltip, a click
 * jumps there. The article's full view drives the fill through `fillRef` (no re-render per scroll); the EPUB reader and the beside and phone readers pass `fraction`.
 * The `epub` skin uses the `ep-foot` rules of books/epubReader.css for the line itself and reader-footer.css for the ticks; the `line` skin uses ui/foot-line.css and reader-footer.css.
 * Also holds NextStoryTile, the card past the article's last page, drawn like a Today tile; its rules are in reader-footer.css.
 * Used by: entries/ArticleReader, books/EpubReaderChrome.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { FootLine } from '@/components/ui/FootLine';
import { stripHtml } from '@/lib/utils';
import type { Entry } from '@/types/api';
import './reader-footer.css';

export interface FooterTick {
  key: string | number;
  /** 0..1 along the track, mapped like the fill. */
  fraction: number;
  /** What the tooltip says. */
  title?: string;
  /** Makes the tick a button that jumps there. */
  onGo?: () => void;
}

export interface ReaderFooterProps {
  /** `epub`: floats over the page and fades; `line`: the FootLine, always in flow. */
  skin?: 'epub' | 'line';
  visible: boolean;
  tone: { dark: boolean; fg: string };
  label: string;
  rightLabel?: string;
  /** The fill as a fraction, when React drives it. */
  fraction?: number;
  /** The fill element, when the reader drives it from its scroll listener. */
  fillRef?: Ref<HTMLDivElement>;
  ticks: FooterTick[];
  /** The label is announced as the reader turns pages. */
  live?: boolean;
  leftTestId?: string;
  /** Test ids of the line and its label; the beside and phone lines use their own so the full view's stay unique. */
  testId?: string;
  labelTestId?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** Inside the track, above the ticks (the EPUB reader's seek input). */
  children?: ReactNode;
}

export function ReaderFooter({
  skin = 'epub',
  visible,
  tone,
  label,
  rightLabel,
  fraction = 0,
  fillRef,
  ticks,
  live = false,
  leftTestId,
  testId = 'reader-progress',
  labelTestId = 'reader-page',
  onKeyDown,
  children,
}: ReaderFooterProps) {
  const [tipKey, setTipKey] = useState<string | number | null>(null);
  const tip = ticks.find((t) => t.key === tipKey && t.title);
  const tickNodes = ticks.map((t) => {
    const style = { left: `${t.fraction * 100}%` };
    return t.onGo ? (
      <button
        key={t.key}
        type="button"
        className="tick rf-tick"
        style={style}
        aria-label={t.title ? `Go to ${t.title}` : 'Go to section'}
        data-testid="section-tick"
        onClick={t.onGo}
        onMouseEnter={() => setTipKey(t.key)}
        onMouseLeave={() => setTipKey((k) => (k === t.key ? null : k))}
        onFocus={() => setTipKey(t.key)}
        onBlur={() => setTipKey((k) => (k === t.key ? null : k))}
      />
    ) : (
      <span key={t.key} className="tick" style={style} />
    );
  });
  const tipNode = tip ? (
    <span className="rf-tip" role="tooltip" data-testid="section-tip" style={{ left: `${tip.fraction * 100}%` }}>{tip.title}</span>
  ) : null;
  const width = `${Math.min(Math.max(fraction, 0), 1) * 100}%`;
  if (skin === 'line') {
    return (
      <FootLine
        className="rf-foot rf-line"
        data-testid={testId}
        left={<span data-testid={labelTestId} {...(live ? { role: 'status', 'aria-live': 'polite' as const } : {})}>{label}</span>}
        middle={
          <div className="lh-foot-track">
            <div ref={fillRef} className="fill" style={{ width }} />
            {children}
            {tickNodes}
            {tipNode}
          </div>
        }
        right={<span {...(leftTestId ? { 'data-testid': leftTestId } : {})}>{rightLabel ?? ''}</span>}
      />
    );
  }
  return (
    <div
      className="ep-foot rf-foot"
      data-testid={testId}
      data-visible={visible}
      data-dark={tone.dark}
      style={{ ['--ep-fg' as string]: tone.fg }}
      onKeyDown={onKeyDown}
    >
      <span className="pg" data-testid={labelTestId} {...(live ? { role: 'status', 'aria-live': 'polite' as const } : {})}>{label}</span>
      <div className="track">
        <div ref={fillRef} className="fill" style={{ width }} />
        {children}
        {tickNodes}
        {tipNode}
      </div>
      <span className="left" {...(leftTestId ? { 'data-testid': leftTestId } : {})}>{rightLabel ?? ''}</span>
    </div>
  );
}

interface NextStoryTileProps {
  /** The story after this one, in the order Next walks; absent at the end of the view. */
  next?: Entry;
  /** What the list is called ("Technology", "Today"). */
  viewName: string;
  onOpen: () => void;
  onClose: () => void;
}

/** The first couple of sentences of a story, for the tile's excerpt. */
function excerptOf(entry: Entry): string {
  const text = stripHtml(entry.content || '').replace(/s+/g, ' ').trim();
  return text.length > 220 ? `${text.slice(0, 220).replace(/s+S*$/, '')}…` : text;
}

/**
 * The card past the last page: a Today tile (radius 16, paper-2) with a kicker, a Geist headline and a Literata excerpt.
 * One more turn, Enter or a click opens the story. With no story after this one it says "You're at the end of <view>" with Close.
 */
export function NextStoryTile({ next, viewName, onOpen, onClose }: NextStoryTileProps) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);

  if (!next) {
    return (
      <div className="rf-next" role="region" aria-label={`You're at the end of ${viewName}`} data-testid="next-card" data-end="true">
        <div className="kick">Last page</div>
        <div className="ttl">You&rsquo;re at the end of {viewName}</div>
        <button ref={ref} type="button" className="rf-next-close" data-testid="next-card-close" onClick={onClose}>Close</button>
      </div>
    );
  }
  const minutes = next.reading_time > 0 ? `${next.reading_time} min` : null;
  const meta = [next.feed?.title, minutes, 'turn the page to start'].filter(Boolean).join(' · ');
  const excerpt = excerptOf(next);
  return (
    <div className="rf-next" role="region" aria-label={`Next in ${viewName}`} data-testid="next-card">
      <button ref={ref} type="button" className="rf-next-open" aria-label={`Open ${next.title}`} data-testid="next-card-open" onClick={onOpen}>
        <span className="kick">Last page &middot; next in {viewName}</span>
        <span className="ttl">{next.title}</span>
        {excerpt ? <span className="dek">{excerpt}</span> : null}
        <span className="meta">{meta}</span>
      </button>
    </div>
  );
}
