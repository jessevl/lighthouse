/**
 * @file History.tsx
 * @description History: the episodes you played, newest first. Skipped episodes are not here; they stay on their show's page. Tap one to play it again.
 * Used by: ListenView.
 */
import { useMemo } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { playNow } from '@/lib/player/api';
import { shortDate } from './model';
import { ShowArt } from './ShowArt';
import { useEntryList } from './listenUi';
import { EpisodeMore } from './EpisodeMore';
import { ViewFrame } from './ViewFrame';

export function History() {
  const list = useEntryList({ kind: 'show', media_state: 'played', order: 'published_at', direction: 'desc', limit: 100 }, 'history');
  // Newest play first: the progress time is when you last listened.
  const entries = useMemo(
    () => [...list.entries].sort((a, b) => (b.progress?.updated_at ?? Date.parse(b.published_at)) - (a.progress?.updated_at ?? Date.parse(a.published_at))),
    [list.entries],
  );

  return (
    <ViewFrame
      icon="recent"
      title="History"
      testId="listen-history"
      meta={list.total ? `${list.total.toLocaleString('en-GB')} played` : undefined}
      footLeft={<b>History</b>}
      footMiddle={entries.length ? 'Newest first' : undefined}
    >
      {entries.length === 0 && !list.loading ? (
        <div className="lh-listen-empty">
          <EmptyState kind="queue" scene="recordCrate" size="full" title="Nothing played yet" testId="listen-empty">
            Episodes you have listened to are kept here.
          </EmptyState>
        </div>
      ) : (
        <ul className="lh-listen-list" aria-label="Played episodes">
          {entries.map((entry) => (
            <li key={entry.id} className="lh-listen-row" data-testid="history-row">
              <button type="button" className="lh-listen-main" onClick={() => playNow('episode', entry)} aria-label={`Play ${entry.title} again`}>
                <ShowArt feed={entry.feed} size={56} />
                <span className="lh-listen-text">
                  <span className="lh-listen-meta">{entry.feed?.title}</span>
                  <span className="lh-listen-title">{entry.title}</span>
                </span>
              </button>
              <EpisodeMore entry={entry} />
              <span className="lh-listen-len">{entry.progress?.updated_at ? `Played ${shortDate(entry.progress.updated_at)}` : 'Played'}</span>
            </li>
          ))}
        </ul>
      )}
    </ViewFrame>
  );
}
