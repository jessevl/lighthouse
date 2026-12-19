/**
 * @file NewGrid.tsx
 * @description Watch's New view: the videos that arrived and wait for a decision, in a three-column grid grouped by day. Nothing plays by itself. The bar has Calm titles, Grid · List and Mark all seen; the foot line says "N from M channels" and what was left out (Shorts, live streams). Later puts a video in Watch later, Skip drops it; both leave New and Skip can be undone.
 * Used by: WatchView.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/api/client';
import { StageBar } from '@/components/shell/StageBar';
import { EmptyState } from '@/components/ui/EmptyState';
import { FootLine } from '@/components/ui/FootLine';
import { LineIcon } from '@/icons/LineIcon';
import { formatRuntime, fromChannels, groupByDay, leftOutText, videoCount } from '@/lib/youtube/format';
import { useMediaStore } from '@/stores/media';
import { toastUndo, useToastsStore } from '@/stores/toasts';
import type { Entry } from '@/types/api';
import { CalmPill, ModePill, type ListMode } from './Pills';
import { VideoTile } from './VideoTile';
import { arrivalOf, useWatchNew } from './watch-new';
import { openVideo } from './open-video';

function say(message: string): void {
  useToastsStore.getState().push({ message, durationMs: 3000 });
}

export function NewGrid({ phone }: { phone: boolean }) {
  const entries = useWatchNew((s) => s.entries);
  const loaded = useWatchNew((s) => s.loaded);
  const error = useWatchNew((s) => s.error);
  const summary = useMediaStore((s) => s.summary);
  const [mode, setMode] = useState<ListMode>('grid');
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void useWatchNew.getState().load();
    void useMediaStore.getState().refreshSummary();
  }, []);

  const groups = useMemo(() => groupByDay(entries, (e) => Date.parse(e.published_at) || arrivalOf(e)), [entries]);
  const channels = useMemo(() => new Set(entries.map((e) => e.feed_id)).size, [entries]);
  const runtime = useMemo(() => entries.reduce((sum, e) => sum + (e.duration ?? 0), 0), [entries]);

  /** After a tile leaves, keep keyboard focus in the grid. */
  const refocus = (index: number) => {
    requestAnimationFrame(() => {
      const tiles = bodyRef.current?.querySelectorAll<HTMLElement>('.wt-open');
      if (!tiles || tiles.length === 0) return;
      tiles[Math.min(index, tiles.length - 1)]?.focus();
    });
  };
  const indexOf = (entry: Entry) => entries.findIndex((e) => e.id === entry.id);

  const later = (entry: Entry) => {
    const at = indexOf(entry);
    const removed = useWatchNew.getState().remove([entry.id]);
    api
      .addToQueue({ queue: 'watch_later', kind: 'video', entry_id: entry.id, title: entry.title, at: 'last' })
      .then(() => {
        say('Added to Watch later');
        void useMediaStore.getState().load('watch_later');
        void useMediaStore.getState().refreshSummary();
      })
      .catch(() => {
        useWatchNew.getState().restore(removed);
        say('Could not add that to Watch later');
      });
    refocus(at);
  };

  const skip = (entry: Entry) => {
    const at = indexOf(entry);
    const removed = useWatchNew.getState().remove([entry.id]);
    api
      .setMediaState(entry.id, 'skipped')
      .then(() => {
        void useMediaStore.getState().refreshSummary();
        toastUndo('Skipped that video', () => {
          useWatchNew.getState().restore(removed);
          void useMediaStore.getState().setState(entry.id, 'new');
        });
      })
      .catch(() => {
        useWatchNew.getState().restore(removed);
        say('Could not skip that video');
      });
    refocus(at);
  };

  const notInterested = (entry: Entry) => {
    const at = indexOf(entry);
    const removed = useWatchNew.getState().remove([entry.id]);
    api
      .setMediaState(entry.id, 'skipped')
      .then(() => {
        void useMediaStore.getState().refreshSummary();
        toastUndo('Not interested in that video', () => {
          useWatchNew.getState().restore(removed);
          void useMediaStore.getState().setState(entry.id, 'new');
        });
      })
      .catch(() => {
        useWatchNew.getState().restore(removed);
        say('Could not leave that video out');
      });
    refocus(at);
  };

  const markAllSeen = async () => {
    if (entries.length === 0) return;
    const ids = entries.map((e) => e.id);
    const removed = useWatchNew.getState().remove(ids);
    try {
      await api.setMediaStateBulk(ids, 'library');
      void useMediaStore.getState().refreshSummary();
      toastUndo(`Marked ${videoCount(ids.length)} seen`, () => {
        useWatchNew.getState().restore(removed);
        void api.setMediaStateBulk(ids, 'new').then(() => useMediaStore.getState().refreshSummary());
      });
    } catch {
      useWatchNew.getState().restore(removed);
      say('Could not mark those seen');
    }
  };

  const move = (entry: Entry, delta: number) => {
    const tiles = bodyRef.current?.querySelectorAll<HTMLElement>('.wt-open');
    if (!tiles) return;
    const next = Math.max(0, Math.min(tiles.length - 1, indexOf(entry) + delta));
    tiles[next]?.focus();
  };

  const actions = (
    <>
      <CalmPill />
      <ModePill mode={mode} onChange={setMode} />
      <button type="button" className="lh-tool wt-pill" onClick={() => void markAllSeen()} disabled={entries.length === 0} data-testid="mark-all-seen">
        Mark all seen
      </button>
    </>
  );
  const meta = entries.length ? `${videoCount(entries.length)}${runtime ? ` · ${formatRuntime(runtime)}` : ''}` : undefined;
  const left = summary ? leftOutText(summary.watch.left_out.shorts, summary.watch.left_out.live) : '';

  return (
    <>
      {phone ? <div className="wt-phonebar">{actions}</div> : <StageBar icon={<LineIcon name="inbox" size={20} />} title="New" meta={meta} actions={actions} />}
      <div className="wt-body" ref={bodyRef} data-testid="watch-new">
        {!loaded ? null : entries.length === 0 ? (
          <div className="wt-empty">
            <EmptyState kind="queue" scene="reel" size="full" title={error ? 'Could not load New' : 'No new videos'} testId="watch-empty">
              {error ? 'Check your connection and try again.' : 'New videos from the channels you follow arrive here.'}
            </EmptyState>
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.group} className="wt-day" aria-label={g.label}>
              <h3 className="wt-dayhead">
                {g.label} <span className="wt-dayhead-n">{g.items.length.toLocaleString('en-GB')}</span>
              </h3>
              <div className="wt-grid" data-mode={mode}>
                {g.items.map((entry) => (
                  <VideoTile key={entry.id} entry={entry} mode={mode} onOpen={openVideo} onLater={later} onSkip={skip} onNotInterested={notInterested} onMove={move} />
                ))}
              </div>
            </section>
          ))
        )}
        {phone && entries.length ? (
          <p className="wt-quiet wt-phonefoot" data-testid="watch-foot">
            {[fromChannels(entries.length, channels), left].filter(Boolean).join(' · ')}
          </p>
        ) : null}
      </div>
      {phone ? null : (
        <FootLine
          data-testid="watch-foot"
          left={<b>New</b>}
          middle={<span>{entries.length ? fromChannels(entries.length, channels) : ''}</span>}
          right={left || undefined}
        />
      )}
    </>
  );
}
