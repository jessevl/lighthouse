/**
 * @file VideoRow.tsx
 * @description A video as a row: picture, calm title, channel, length and what is left. Watch later uses it with a drag handle and a remove button; History without them.
 * Used by: WatchLater, WatchHistory.
 */
import type { DragEvent, KeyboardEvent, ReactNode } from 'react';
import type { Entry } from '@/types/api';
import { clock, timeLeft } from '@/lib/youtube/format';
import { Thumb } from './Thumb';
import { useShownTitle } from './useCalm';
import { watchProgress } from '@/lib/youtube/progress';
import { LineIcon } from '@/icons/LineIcon';

interface VideoRowProps {
  entry: Entry;
  onOpen: (entry: Entry) => void;
  /** Quiet text after the channel (e.g. "Watched 2 days ago"). */
  note?: string;
  handle?: boolean;
  trailing?: ReactNode;
  dragging?: boolean;
  dropBefore?: boolean;
  dropAfter?: boolean;
  onDragStart?: (e: DragEvent) => void;
  onDragOver?: (e: DragEvent) => void;
  onDrop?: (e: DragEvent) => void;
  onDragEnd?: (e: DragEvent) => void;
  onKeyDown?: (e: KeyboardEvent) => void;
}

export function VideoRow({ entry, onOpen, note, handle, trailing, dragging, dropBefore, dropAfter, onDragStart, onDragOver, onDrop, onDragEnd, onKeyDown }: VideoRowProps) {
  const title = useShownTitle(entry.title);
  const wp = watchProgress(entry);
  const fraction = wp.fraction;
  const partly = wp.state === 'started' && !!entry.duration;
  const watched = wp.state === 'watched';
  const left = partly ? timeLeft(entry.duration ?? 0, (entry.duration ?? 0) * fraction) : '';
  const length = entry.duration ? clock(entry.duration) : '';
  const bits = [entry.feed?.title, left || length, note].filter(Boolean);
  return (
    <div
      className="wt-row"
      data-testid="watch-row"
      data-watched={watched || undefined}
      data-entry-id={entry.id}
      data-dragging={dragging || undefined}
      data-drop-before={dropBefore || undefined}
      data-drop-after={dropAfter || undefined}
      draggable={handle || undefined}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      onKeyDown={onKeyDown}
    >
      {handle ? (
        <span className="wt-handle" aria-hidden="true" title="Drag to reorder">
          <i />
          <i />
          <i />
        </span>
      ) : null}
      <button type="button" className="wt-row-open" onClick={() => onOpen(entry)} title={title.original ? `Original title: ${title.original}` : undefined}>
        <span className="wt-row-th">
          <Thumb src={entry.image_url} seed={entry.feed_id} entryId={entry.id} px={160} />
          {watched ? (
            <span className="wt-seen" data-testid="row-watched">
              <LineIcon name="check" size={12} /> Watched
            </span>
          ) : null}
          {partly ? (
            <span className="wt-prog" aria-hidden="true">
              <b style={{ width: `${Math.round(fraction * 100)}%` }} />
            </span>
          ) : null}
        </span>
        <span className="wt-row-text">
          <span className="wt-title">{title.text}</span>
          <span className="wt-meta">
            {bits.map((b, i) => (
              <span key={i}>
                {i > 0 ? <span aria-hidden="true">· </span> : null}
                {b}
              </span>
            ))}
          </span>
        </span>
      </button>
      {trailing}
    </div>
  );
}
