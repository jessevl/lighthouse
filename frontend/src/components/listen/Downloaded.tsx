/**
 * @file Downloaded.tsx
 * @description Downloaded: the episodes saved on this device, with their sizes (in the line under the title) and a Remove (a trash icon alone on a phone) (the list comes from the player's `useDownloads()`). Tap one to play it without a connection.
 * Used by: ListenView.
 */
import { useMemo } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { LineIcon } from '@/icons/LineIcon';
import { playNow } from '@/lib/player/api';
import { removeDownload, useDownloads } from '@/lib/player/downloads';
import { formatBytes } from './model';
import { PlainArt, ShowArt } from './ShowArt';
import { useEntryList } from './listenUi';
import { ViewFrame } from './ViewFrame';

export function Downloaded() {
  const downloads = useDownloads();
  const ids = useMemo(() => downloads.map((d) => d.entry_id), [downloads]);
  // The saved record knows the title and size; the entry is what Play and Remove act on.
  const list = useEntryList({ entry_ids: ids, limit: 500 }, ids.join(','));
  const byId = useMemo(() => new Map(list.entries.map((e) => [e.id, e])), [list.entries]);
  const total = downloads.reduce((sum, d) => sum + d.size_bytes, 0);

  return (
    <ViewFrame
      icon="download"
      title="Downloaded"
      testId="listen-downloaded"
      meta={downloads.length ? `${downloads.length.toLocaleString('en-GB')} on this device · ${formatBytes(total)}` : undefined}
      footLeft={<b>Downloaded</b>}
      footMiddle={downloads.length ? 'Ready to play without a connection' : undefined}
    >
      {downloads.length === 0 ? (
        <div className="lh-listen-empty">
          <EmptyState kind="queue" scene="basket" size="full" title="Nothing downloaded" testId="listen-empty">
            Episodes you download stay on this device, ready to play without a connection.
          </EmptyState>
        </div>
      ) : (
        <ul className="lh-listen-list" aria-label="Downloaded episodes">
          {downloads.map((d) => {
            const entry = byId.get(d.entry_id);
            return (
              <li key={d.entry_id} className="lh-listen-row" data-testid="downloaded-row">
                <button type="button" className="lh-listen-main" disabled={!entry} onClick={() => entry && playNow('episode', entry)} aria-label={`Play ${d.title}`}>
                  {entry?.feed ? <ShowArt feed={entry.feed} size={56} /> : <PlainArt size={56} letter={d.feed_title} />}
                  <span className="lh-listen-text">
                    <span className="lh-listen-title lh-dl-title">{d.title}</span>
                    <span className="lh-listen-meta">{[d.feed_title, formatBytes(d.size_bytes)].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
                <button type="button" className="lh-tool small lh-dl-remove" disabled={!entry} onClick={() => entry && void removeDownload(entry)} aria-label={`Remove the download of ${d.title}`}>
                  <LineIcon name="trash" size={14} />
                  <span className="lh-dl-remove-label">Remove</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </ViewFrame>
  );
}
