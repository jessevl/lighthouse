/**
 * @file WatchLater.tsx
 * @description Watch later: the video queue, ordered and draggable (or Alt+↑/↓), with the time left of each and in all. Play all goes in order from the top and stops at the end. The queue lives on the server, so every device shares one order.
 * Used by: WatchView.
 */
/* eslint-disable react-refresh/only-export-components -- secondsLeft is the queue's total rule, exported for its tests */
import { lazy, Suspense, useEffect, useMemo, useState, type DragEvent, type KeyboardEvent } from 'react';
import { StageBar } from '@/components/shell/StageBar';
import { EmptyState } from '@/components/ui/EmptyState';
import { FootLine } from '@/components/ui/FootLine';
import { LineIcon } from '@/icons/LineIcon';
import { keyboardMove, reorder } from '@/lib/drag-order';
import { formatRuntime, videoCount } from '@/lib/youtube/format';
import { useMediaStore } from '@/stores/media';
import type { Entry, QueueItem } from '@/types/api';
import { openVideo, playAllLater } from './open-video';
import { CalmPill } from './Pills';
import { VideoRow } from './VideoRow';

/** Seconds still to watch in a queue. */
export function secondsLeft(items: readonly QueueItem[]): number {
  return items.reduce((sum, i) => {
    const d = i.entry?.duration ?? 0;
    const f = Math.min(1, i.entry?.progress?.fraction ?? 0);
    return sum + d * (1 - f);
  }, 0);
}

// The band and its picture load after the list, so the entry chunk (which holds this view) does not carry them.
const Band = lazy(() => import('./WatchBand').then((m) => ({ default: m.WatchBand })));

export function WatchLater({ phone }: { phone: boolean }) {
  const queue = useMediaStore((s) => s.watchLater);
  const summary = useMediaStore((s) => s.summary);
  const items = useMemo(() => queue.filter((i) => i.kind === 'video' && i.entry), [queue]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [gap, setGap] = useState<number | null>(null);

  useEffect(() => {
    void useMediaStore.getState().load('watch_later');
  }, []);

  const ids = items.map((i) => i.id);
  const commit = (next: string[]) => void useMediaStore.getState().reorder('watch_later', next);

  const onDragOver = (index: number) => (e: DragEvent) => {
    if (dragId == null) return;
    e.preventDefault();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setGap(e.clientY < rect.top + rect.height / 2 ? index : index + 1);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    if (dragId != null && gap != null) commit(reorder(ids, ids.indexOf(dragId), gap));
    setDragId(null);
    setGap(null);
  };
  const onKey = (item: QueueItem) => (e: KeyboardEvent) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const next = keyboardMove(ids, item.id, e.key === 'ArrowUp' ? -1 : 1);
    if (!next) return;
    e.preventDefault();
    commit(next);
  };

  const left = secondsLeft(items);
  const meta = items.length ? `${videoCount(items.length)}${left > 0 ? ` · ${formatRuntime(left)} left` : ''}` : undefined;
  const actions = (
    <>
      <CalmPill />
      {items.length ? (
        <button type="button" className="lh-tool wt-pill" onClick={() => void useMediaStore.getState().clear('watch_later')} title="Empty Watch later (Undo puts it back)" data-testid="clear-later">
          Clear
        </button>
      ) : null}
      <button type="button" className="lh-tool wt-pill wt-ink" onClick={playAllLater} disabled={items.length === 0} data-testid="play-all">
        <LineIcon name="playsolid" size={14} />
        Play all
      </button>
    </>
  );

  return (
    <>
      {phone ? <div className="wt-phonebar">{actions}</div> : <StageBar icon={<LineIcon name="upnext" size={20} />} title="Watch later" meta={meta} actions={actions} />}
      <div className="wt-body wt-queue" data-testid="watch-later">
        {items.length === 0 ? (
          <div className="wt-empty">
            <EmptyState kind="queue" scene="tv" size="full" title="Nothing saved to watch" testId="watch-empty">
              Videos you add to Watch later wait here, in order.
            </EmptyState>
          </div>
        ) : (
          <>
            <Suspense fallback={null}>
              <Band items={items} left={left} newCount={summary?.watch.new ?? 0} phone={phone} />
            </Suspense>
            <div className="wt-list" role="list" onDragLeave={(e) => (e.currentTarget === e.target ? setGap(null) : undefined)}>
              {items.map((item, index) => (
                <VideoRow
                  key={item.id}
                  entry={item.entry as Entry}
                  onOpen={openVideo}
                  handle
                  dragging={dragId === item.id}
                  dropBefore={dragId != null && gap === index && dragId !== item.id}
                  dropAfter={dragId != null && gap === items.length && index === items.length - 1}
                  onDragStart={(e) => {
                    setDragId(item.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', String(item.id));
                  }}
                  onDragOver={onDragOver(index)}
                  onDrop={onDrop}
                  onDragEnd={() => {
                    setDragId(null);
                    setGap(null);
                  }}
                  onKeyDown={onKey(item)}
                  trailing={
                    <button type="button" className="wt-x" aria-label="Remove from Watch later" title="Remove from Watch later" onClick={() => void useMediaStore.getState().remove(item.id)}>
                      <LineIcon name="close" size={16} />
                    </button>
                  }
                />
              ))}
            </div>
          </>
        )}
      </div>
      {phone ? null : <FootLine left={<b>Watch later</b>} middle={<span>{items.length ? 'Drag to reorder. Play all goes in order and stops at the end.' : ''}</span>} />}
    </>
  );
}
