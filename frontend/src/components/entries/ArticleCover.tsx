/**
 * @file ArticleCover.tsx
 * @description The cover of an article whose story has no picture: its clay object, large, on the feed's hue, at the full width of the column (16:9, at most 55 % of the viewport's height, rounded like a photo cover). As the article scrolls the object sinks a little slower than the page, up to a quarter of the cover's height. Under reduced motion and e-ink it stands still. The cover is decoration; the title and the byline beside it say everything.
 *
 * Used by: ArticleContent (the scrolling reader; the paged reader keeps its first page for the text).
 */
import { useEffect, useRef, useState } from 'react';
import { StoryArt } from '@/components/ui/StoryArt';
import { storyOfEntry } from '@/lib/pictures/storyRef';
import { useSettingsStore } from '@/stores/settings';
import type { Entry } from '@/types/api';

/** How much slower than the page the object sinks, and the most it sinks (a share of the cover's height). */
const SINK_RATE = 0.24;
const SINK_MAX = 0.24;
/** The sink moves in steps this big (px), so a scroll does not repaint the canvas on every pixel. */
const SINK_STEP = 3;

/** The nearest ancestor that scrolls vertically. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}

export function ArticleCover({ entry }: { entry: Entry }) {
  const box = useRef<HTMLDivElement>(null);
  const eink = useSettingsStore((s) => s.einkMode);
  const [sink, setSink] = useState(0);

  useEffect(() => {
    const el = box.current;
    if (!el || eink || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const scroller = scrollParent(el);
    if (!scroller) return;
    const move = () => {
      const max = el.clientHeight * SINK_MAX;
      const raw = Math.min(Math.max(0, scroller.scrollTop) * SINK_RATE, max);
      setSink(Math.round(raw / SINK_STEP) * SINK_STEP);
    };
    move();
    scroller.addEventListener('scroll', move, { passive: true });
    return () => scroller.removeEventListener('scroll', move);
  }, [eink, entry.id]);

  return (
    <div ref={box} className="mb-8 -mx-2 sm:mx-0 aspect-[16/9] max-h-[55vh] w-full overflow-hidden rounded-xl" data-testid="article-cover">
      <StoryArt story={storyOfEntry(entry)} sink={eink ? 0 : sink} />
    </div>
  );
}
