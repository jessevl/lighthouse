/**
 * @file ListenPane.tsx
 * @description The Listen pane: Up next (count), New (the count, in coral), Downloaded and History, then the shows you follow in your order. Drag a show to reorder it (saved as its position), a dot marks a show with episodes in New, and the + in the header opens Add. The foot holds Manage shows. `ListenPaneBody` is the same list on the phone, under the Shows tab.
 * Used by: DesktopShell (PaneFor), ListenView (phone).
 */
import { useEffect } from 'react';
import { PaneFrame, PaneRow, PaneSection } from '@/components/shell/PaneParts';
import type { PaneActions } from '@/components/shell/panes';
import { useShows } from '@/stores/feeds';
import { useMediaStore, type ListenViewName } from '@/stores/media';
import { useDownloads } from '@/lib/player/downloads';
import { ShowArt } from './ShowArt';
import { useEnsureRules, useRulesStore } from './rules';
import { useListenUi, useNewFeedIds } from './listenUi';
import { useRowReorder } from './useRowReorder';
import '@/components/shell/media-views.css';
import './listen.css';

const ROWS: { id: ListenViewName; label: string; icon: 'upnext' | 'inbox' | 'download' | 'recent' }[] = [
  { id: 'upnext', label: 'Up next', icon: 'upnext' },
  { id: 'new', label: 'New', icon: 'inbox' },
  { id: 'downloaded', label: 'Downloaded', icon: 'download' },
  { id: 'history', label: 'History', icon: 'recent' },
];

/** The rows and the shows. `onPick` runs after a row changes the view (the phone leaves its Shows list). */
export function ListenPaneBody({ onPick }: { onPick?: () => void }) {
  const view = useMediaStore((s) => s.listenView);
  const setView = useMediaStore((s) => s.setListenView);
  const summary = useMediaStore((s) => s.summary);
  const manage = useListenUi((s) => s.manage);
  const downloads = useDownloads();
  const shows = useShows();
  const newIds = useNewFeedIds(summary?.listen.new);
  useEnsureRules(shows.map((s) => s.id));
  useEffect(() => {
    void useMediaStore.getState().refreshSummary();
    void useMediaStore.getState().load('up_next');
  }, []);
  const reorder = useRowReorder(
    shows.map((s) => s.id),
    (ids) => void useRulesStore.getState().reorderShows(ids),
  );

  const counts: Partial<Record<ListenViewName, number>> = { upnext: summary?.listen.up_next, new: summary?.listen.new, downloaded: downloads.length };
  const go = (next: { name: ListenViewName; feedId?: string }) => {
    useListenUi.getState().setManage(false);
    setView(next);
    onPick?.();
  };

  return (
    <>
      <PaneSection title="Listen">
        {ROWS.map((row) => (
          <div key={row.id} className="lh-listen-prow" data-hot={row.id === 'new' || undefined}>
            <PaneRow label={row.label} icon={row.icon} count={counts[row.id]} current={!manage && view.name === row.id} onClick={() => go({ name: row.id })} />
          </div>
        ))}
      </PaneSection>
      <PaneSection title="Shows">
        {shows.length === 0 ? <p className="lh-pane-note">No shows yet. Follow one with the + above.</p> : null}
        <div {...reorder.containerProps} className="lh-listen-shows">
          {shows.map((show, index) => (
            <div key={show.id} className="lh-listen-prow" data-testid="show-row" data-dot={newIds.has(show.id) || undefined} {...reorder.rowProps(show.id, index, 'row')}>
              <PaneRow
                label={show.title}
                title={show.title}
                icon={<ShowArt feed={show} size={20} radius={5} />}
                current={!manage && view.name === 'show' && view.feedId === show.id}
                onClick={() => go({ name: 'show', feedId: show.id })}
              />
              {newIds.has(show.id) ? <span className="lh-listen-newdot" role="img" aria-label="New episodes" /> : null}
            </div>
          ))}
        </div>
      </PaneSection>
    </>
  );
}

export function ListenPane({ actions }: { actions?: Pick<PaneActions, 'onAddFeed'> }) {
  const manage = useListenUi((s) => s.manage);
  return (
    <PaneFrame
      title="Listen"
      action={actions ? { label: 'Add a show', onClick: () => actions.onAddFeed(undefined, 'link') } : undefined}
      footer={<PaneRow label="Manage shows" icon="managefeeds" current={manage} onClick={() => useListenUi.getState().setManage(true)} />}
    >
      <ListenPaneBody />
    </PaneFrame>
  );
}
