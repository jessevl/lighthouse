/**
 * @file WatchHistory.tsx
 * @description History: the videos you have watched, newest first. Opening one watches it again.
 * Used by: WatchView.
 */
/* eslint-disable react-refresh/only-export-components -- watchedAt is the history's sort rule, exported for its tests */
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/api/client';
import { StageBar } from '@/components/shell/StageBar';
import { EmptyState } from '@/components/ui/EmptyState';
import { FootLine } from '@/components/ui/FootLine';
import { LineIcon } from '@/icons/LineIcon';
import { videoCount } from '@/lib/youtube/format';
import { formatRelativeTime } from '@/lib/utils';
import type { Entry } from '@/types/api';
import { openVideo } from './open-video';
import { CalmPill } from './Pills';
import { VideoRow } from './VideoRow';

/** When the video was last watched, in ms. */
export function watchedAt(entry: Entry): number {
  const t = entry.progress?.updated_at ?? 0;
  if (t > 0) return t;
  return Date.parse(entry.published_at) || 0;
}

export function WatchHistory({ phone }: { phone: boolean }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .getEntries({ kind: 'channel', media_state: 'played', order: 'published_at', direction: 'desc', limit: 100 })
      .then((res) => {
        if (alive) setEntries([...res.entries].sort((a, b) => watchedAt(b) - watchedAt(a)));
      })
      .catch(() => undefined)
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, []);

  const rows = useMemo(() => entries, [entries]);
  return (
    <>
      {phone ? <div className="wt-phonebar"><CalmPill /></div> : <StageBar icon={<LineIcon name="recent" size={20} />} title="History" meta={rows.length ? videoCount(rows.length) : undefined} actions={<CalmPill />} />}
      <div className="wt-body" data-testid="watch-history">
        {!loaded ? null : rows.length === 0 ? (
          <div className="wt-empty">
            <EmptyState kind="queue" scene="popcorn" size="full" title="Nothing watched yet" testId="watch-empty">
              Videos you have watched are kept here.
            </EmptyState>
          </div>
        ) : (
          <div className="wt-list" role="list">
            {rows.map((entry) => (
              <VideoRow key={entry.id} entry={entry} onOpen={openVideo} note={`Watched ${formatRelativeTime(new Date(watchedAt(entry)).toISOString())}`} />
            ))}
          </div>
        )}
      </div>
      {phone ? null : <FootLine left={<b>History</b>} middle={<span>{rows.length ? 'Newest first' : ''}</span>} />}
    </>
  );
}
