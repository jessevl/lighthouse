/**
 * @file LeadBlock.tsx
 * @description The lead of a Feeds list arranged as a front page: the freshest story with a picture as one large card, and up to three more as minis beside it (Cards layout); in the List layout one compact lead, a single larger row with a thumbnail that costs about two rows. The phone and the list beside an open story have none. It sits on top of the list's first screen and scrolls away with it (on e-ink: the first page only).
 * The cards take part in the selection and the article menu like the rows do. Each card is a plain element with one stretched button, the title, whose ::after covers it (the open target, focus ring and gestures), so no button nests in another.
 * Used by: StoryList (List layout), EntryList (Cards layout).
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { cn, getExcerpt } from '@/lib/utils';
import { entryPicture } from '@/lib/entry-meta';
import { useSelectionStore } from '@/stores/selection';
import type { Entry } from '@/types/api';
import { EntryMeta, PickBox, Thumb } from './EntryCard';
import { useRowGestures, type RowGestureHandlers } from './useRowGestures';

interface LeadBlockProps {
  stories: Entry[];
  /** The List layout's compact lead: one larger row with a thumbnail (the first story only). */
  compact?: boolean;
  showExcerpt: boolean;
  onSelect: (entry: Entry) => void;
  gestures?: Partial<RowGestureHandlers>;
}

interface CardProps {
  entry: Entry;
  onSelect: (entry: Entry) => void;
  gestures?: Partial<RowGestureHandlers>;
}

/** A picture this much taller than the card's wide frame would lose most of itself to a crop (an illustration, a chart): it is shown whole. */
const WHOLE_BELOW_RATIO = 1.3;

/** The lead card's picture: cropped to the frame like a photograph, or shown whole and centred when it is square or tall. */
function LeadPicture({ src }: { src: string }) {
  const [whole, setWhole] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const judge = (img: HTMLImageElement) => setWhole(img.naturalWidth > 0 && img.naturalWidth / img.naturalHeight < WHOLE_BELOW_RATIO);
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (img?.complete) judge(img);
  }, [src]);
  return (
    <div className="pic" data-whole={whole ? '' : undefined}>
      <img ref={imgRef} src={src} alt="" decoding="async" onLoad={(e) => judge(e.currentTarget)} />
    </div>
  );
}

function LeadMain({ entry: main, onSelect, gestures, showExcerpt }: CardProps & { showExcerpt: boolean }) {
  const picked = useSelectionStore((s) => s.selectedIds.has(main.id));
  const picking = useSelectionStore((s) => s.selectedIds.size > 0);
  const pointer = useRowGestures(main, { onSelect, ...gestures });
  const mainPicture = entryPicture(main);
  const mainUnread = main.status === 'unread';
  const excerpt = showExcerpt ? getExcerpt(main.content, 160) : '';
  return (
    <div className="lh-lc" data-entry-id={main.id} data-picked={picked} data-read={!mainUnread}>
      {mainPicture ? <LeadPicture src={mainPicture} /> : <div className="pic" />}
      <div className="body">
        <div className="inline-flex items-center gap-1.5">
          {picking ? <PickBox on={picked} /> : mainUnread ? <span className="lh-ud" aria-label="Unread" style={{ width: 8, height: 8 }} /> : null}
          <EntryMeta entry={main} wide />
        </div>
        <div className={cn('ttl', !mainUnread && 'rd')}>
          <button type="button" className="lh-stretch" aria-pressed={picking ? picked : undefined} {...pointer}>{main.title}</button>
        </div>
        {excerpt ? <div className="exc">{excerpt}</div> : null}
      </div>
    </div>
  );
}

function LeadMini({ entry, onSelect, gestures }: CardProps) {
  const picked = useSelectionStore((s) => s.selectedIds.has(entry.id));
  const picking = useSelectionStore((s) => s.selectedIds.size > 0);
  const pointer = useRowGestures(entry, { onSelect, ...gestures });
  const picture = entryPicture(entry);
  const unread = entry.status === 'unread';
  return (
    <div className="lh-mini" data-entry-id={entry.id} data-picked={picked} data-read={!unread}>
      <div style={{ minWidth: 0 }}>
        <div className="inline-flex max-w-full items-center gap-1.5">
          {picking ? <PickBox on={picked} /> : unread ? <span className="lh-ud" aria-label="Unread" /> : null}
          <EntryMeta entry={entry} wide={false} />
        </div>
        <div className={cn('lh-tt', !unread && 'rd')}>
          <button type="button" className="lh-stretch" aria-pressed={picking ? picked : undefined} {...pointer}>{entry.title}</button>
        </div>
      </div>
      {picture ? <Thumb src={picture} entryId={picture === entry.image_url ? entry.id : undefined} /> : <span />}
    </div>
  );
}

export function LeadBlock({ stories, compact = false, showExcerpt, onSelect, gestures }: LeadBlockProps) {
  if (stories.length === 0) return null;
  const [main, ...rest] = stories;
  const minis = compact ? [] : rest;
  return (
    <section className="lh-lead" aria-label="Top stories" data-testid="lead-block" data-compact={compact} data-solo={minis.length === 0}>
      <LeadMain entry={main} onSelect={onSelect} gestures={gestures} showExcerpt={showExcerpt && !compact} />
      {minis.length > 0 ? (
        <div className="lh-side3">
          {minis.map((entry) => (
            <LeadMini key={entry.id} entry={entry} onSelect={onSelect} gestures={gestures} />
          ))}
        </div>
      ) : null}
    </section>
  );
}
