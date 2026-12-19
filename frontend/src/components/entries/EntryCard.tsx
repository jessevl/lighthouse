/**
 * @file EntryCard.tsx
 * @description A story as a row of the list layout: [unread dot | title, one line of excerpt, meta | thumbnail].
 * Wide stage: grid (10px | 1fr | 84px, 15/600 title, 84x62 thumbnail). Beside an open story and on the phone: grid (8px | 1fr | 56px, 14 or 15/600, 56x44).
 * On the phone the title may take two lines and there is no excerpt. The row's height is fixed by the density (lib/list-layout) so the list can be windowed. Unread: coral dot. Read: no dot, ink-2 at weight 500, no fade.
 * Used by: EntryList (list layout).
 */
import { memo, useState } from 'react';
import { ArtImg } from '@/components/ui/ArtImg';
import { LineIcon } from '@/icons/LineIcon';
import { cn, getExcerpt } from '@/lib/utils';
import { entryPicture, formatAge } from '@/lib/entry-meta';
import { listenMinutes } from '@/lib/listen-time';
import { hasCommentsAvailable } from '@/api/comments';
import { FeedIcon } from '@/components/feeds/FeedIcon';
import { useSettingsStore } from '@/stores/settings';
import { useTTSStore } from '@/stores/tts';
import { useSelectionStore } from '@/stores/selection';
import { alsoSources, openStory, shortSource, showEverySource } from '@/lib/also-fold';
import { useRowGestures, type RowGestureHandlers } from './useRowGestures';
import type { Entry } from '@/types/api';
import './entries.css';
import '@/components/ui/menus.css';

/** "Also in [NOS] [BBC]": the other sources of a story told by several feeds as small pills, each opening its story
 * (no AI mark: nothing is written; not coral: a pill names a source, it is not the row's action). On wide rows a last
 * button shows every source again (the fold undone on this device). */
export function AlsoIn({ entry, wide }: { entry: Entry; wide: boolean }) {
  const sources = alsoSources(entry);
  if (sources.length === 0) return null;
  const named = wide ? sources.slice(0, 3) : sources.slice(0, 1);
  const more = sources.length - named.length;
  return (
    <span className="lh-also" data-testid="also-in">
      <span className="dot" />
      <span>Also in</span>
      {named.map((a) => (
        <button
          key={a.id}
          type="button"
          className="lh-also-pill"
          title={`${a.feed_title}: ${a.title}`}
          aria-label={`${shortSource(a.feed_title)}: ${a.title}`}
          onClick={(event) => {
            event.stopPropagation();
            openStory(a.id);
          }}
          onPointerDown={(event) => event.stopPropagation()}
          data-testid="also-in-source"
        >
          {shortSource(a.feed_title)}
        </button>
      ))}
      {more > 0 ? <span className="lh-also-more">+{more}</span> : null}
      {wide ? (
        <button
          type="button"
          className="lh-also-open"
          title="Show every source as its own row"
          aria-label="Show every source as its own row"
          onClick={(event) => {
            event.stopPropagation();
            showEverySource(true);
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <LineIcon name="split" size={12} aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}

/** The meta line: favicon, feed, age, minutes to read (and to listen), the quiet comments mark, the other sources. There is no star and no Read later mark. */
export function EntryMeta({ entry, wide }: { entry: Entry; wide: boolean }) {
  const showReadingTime = useSettingsStore((s) => s.showReadingTime);
  const speed = useTTSStore((s) => s.speed);
  const minutes = entry.reading_time > 0 ? entry.reading_time : 0;
  return (
    <div className="lh-meta">
      <span className="fav" aria-hidden="true">
        <FeedIcon feedId={entry.feed_id} iconId={entry.feed?.icon?.icon_id} size={16} />
      </span>
      <span className="feed">{entry.feed?.title}</span>
      <span className="dot" />
      <span>{formatAge(entry.published_at)}</span>
      {showReadingTime && minutes > 0 ? (
        <>
          <span className="dot" />
          <span>{minutes} min</span>
          {wide ? (
            <>
              <span className="dot" />
              <span className="inline-flex items-center gap-1" title="Time to listen">
                <LineIcon name="listen" size={11} aria-hidden="true" />
                {listenMinutes(minutes, speed)} min to listen
              </span>
            </>
          ) : null}
        </>
      ) : null}
      {wide && hasCommentsAvailable(entry) ? (
        <>
          <span className="dot" />
          <LineIcon name="discussion" size={11} aria-label="Has comments" />
        </>
      ) : null}
      <AlsoIn entry={entry} wide={wide} />
    </div>
  );
}

/** A thumbnail that drops out of the row when its picture fails to load. */
export function Thumb({ src, className, entryId }: { src: string; className?: string; entryId?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <span className={cn('lh-th', className)} aria-hidden="true">
      <ArtImg src={src} kind={entryId ? 'entry' : undefined} id={entryId} px={84} onError={() => setFailed(true)} />
    </span>
  );
}

interface EntryCardProps {
  entry: Entry;
  isSelected: boolean;
  /** Wide stage geometry (Home) rather than the narrow list (Reader, phone). */
  wide: boolean;
  phone: boolean;
  compact: boolean;
  showExcerpt: boolean;
  showImage: boolean;
  first?: boolean;
  last?: boolean;
  onSelect: (entry: Entry) => void;
  /** Selection and the article menu; without them the row only opens the story. */
  gestures?: Partial<RowGestureHandlers>;
}

/** The checkbox that takes the unread dot's place while stories are being picked. */
export function PickBox({ on }: { on: boolean }) {
  return (
    <span className={cn('lh-ck', on && 'on')} aria-hidden="true">
      {on ? (
        <svg width="10" height="10" viewBox="0 0 24 24">
          <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
    </span>
  );
}

export const EntryCard = memo(function EntryCard({
  entry,
  isSelected,
  wide,
  phone,
  compact,
  showExcerpt,
  showImage,
  first,
  last,
  onSelect,
  gestures,
}: EntryCardProps) {
  const picked = useSelectionStore((s) => s.selectedIds.has(entry.id));
  const picking = useSelectionStore((s) => s.selectedIds.size > 0);
  const pointer = useRowGestures(entry, { onSelect, ...gestures });
  const isUnread = entry.status === 'unread';
  const picture = showImage ? entryPicture(entry) : null;
  // The phone rows are drawn without an excerpt: the title takes two lines instead.
  // Roomy rows show two lines of excerpt; the others one.
  const roomy = useSettingsStore((s) => s.density) === 'roomy';
  const excerpt = showExcerpt && !compact && !phone ? getExcerpt(entry.content, roomy ? 260 : 140) : '';
  return (
    <article
      role="button"
      tabIndex={0}
      {...pointer}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          // Shift+Space picks the row without opening it.
          if (event.key === ' ' && event.shiftKey && gestures?.onLongPress) gestures.onLongPress(entry);
          else onSelect(entry);
        }
      }}
      data-entry-id={entry.id}
      data-selected={isSelected}
      data-picked={picked}
      data-picking={picking}
      data-read={!isUnread}
      data-wide={wide}
      data-phone={phone}
      data-compact={compact}
      data-roomy={roomy}
      data-pic={!!picture}
      data-first={!!first}
      data-last={!!last}
      aria-current={isSelected ? 'true' : undefined}
      aria-pressed={picking ? picked : undefined}
      className="lh-row"
    >
      {picking ? <PickBox on={picked} /> : <span className={cn('lh-ud', !isUnread && 'rd')} aria-hidden="true" />}
      <div className="lh-rmain">
        <div className={cn('lh-tt', !isUnread && 'rd')}>{entry.title}</div>
        {excerpt ? <div className="lh-ex">{excerpt}</div> : null}
        <EntryMeta entry={entry} wide={wide && !compact} />
      </div>
      {picture ? <Thumb src={picture} entryId={picture === entry.image_url ? entry.id : undefined} /> : null}
      {gestures?.onMenu ? (
        <button
          type="button"
          className="lh-row-more"
          aria-label={`More actions for ${entry.title}`}
          aria-haspopup="menu"
          onClick={(event) => {
            event.stopPropagation();
            const button = event.currentTarget;
            const rect = button.getBoundingClientRect();
            gestures.onMenu?.(entry, { x: rect.left, y: rect.bottom + 4, restoreFocus: button });
          }}
        >
          <LineIcon name="more" size={18} />
        </button>
      ) : null}
    </article>
  );
});
