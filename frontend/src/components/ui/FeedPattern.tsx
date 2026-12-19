/**
 * @file FeedPattern.tsx
 * @description A feed's generated cover, drawn inline from lib/covers: a calm pattern in the feed's hue, for where a picture would go and there is none. It fills its parent (the parent sets the size and the corners); aria-hidden. The light/dark drawing and the e-ink drawing are both in the markup and feed-pattern.css shows the right one, so there is no theme state here.
 * Used by: the Cards layout (EntryList), the icon gallery.
 */
import { useMemo } from 'react';
import { feedPattern } from '@/lib/covers';
import type { HueName } from '@frameer/lib/hues';
import { useFeedHue } from '@/stores/hues';
import { cn } from '@frameer/lib/design-system';
import './feed-pattern.css';

export interface FeedPatternProps {
  feedId: string;
  /** The drawing's own grid (the svg then scales to fill, cropping). Defaults to 160 x 100. */
  width?: number;
  height?: number;
  /** Paint with this hue instead of the feed's own (the dev gallery). */
  hue?: HueName;
  className?: string;
}

export function FeedPattern({ feedId, width = 160, height = 100, hue, className }: FeedPatternProps) {
  const own = useFeedHue(feedId);
  const used = hue ?? own;
  const html = useMemo(
    () =>
      feedPattern(feedId, { hue: used, width, height, mode: 'light' }).replace('<svg ', '<svg class="lh-fp-color" ') +
      feedPattern(feedId, { hue: used, width, height, mode: 'eink' }).replace('<svg ', '<svg class="lh-fp-eink" '),
    [feedId, used, width, height],
  );
  return <span aria-hidden="true" className={cn('lh-fp', className)} dangerouslySetInnerHTML={{ __html: html }} />;
}
