/**
 * @file ManageShows.tsx
 * @description Manage shows: every show you follow in your pane order, with a grip to reorder (or the arrow keys on it) and Unfollow. Leaving a show asks first.
 * Used by: ListenView.
 */
import { useState } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { LineIcon } from '@/icons/LineIcon';
import { useShows } from '@/stores/feeds';
import { useMediaStore } from '@/stores/media';
import type { Feed } from '@/types/api';
import { useEnsureRules, useRulesStore } from './rules';
import { ShowArt } from './ShowArt';
import { UnfollowShow } from './UnfollowShow';
import { useRowReorder } from './useRowReorder';
import { ViewFrame } from './ViewFrame';

export function ManageShows({ onBack }: { onBack: () => void }) {
  const shows = useShows();
  const setView = useMediaStore((s) => s.setListenView);
  const [leaving, setLeaving] = useState<Feed | null>(null);
  useEnsureRules(shows.map((s) => s.id));
  const reorder = useRowReorder(
    shows.map((s) => s.id),
    (ids) => void useRulesStore.getState().reorderShows(ids),
  );

  return (
    <ViewFrame
      icon="managefeeds"
      title="Manage shows"
      testId="listen-manage"
      onBack={onBack}
      meta={shows.length ? `${shows.length.toLocaleString('en-GB')} ${shows.length === 1 ? 'show' : 'shows'}` : undefined}
      footLeft={<b>Manage shows</b>}
      footMiddle={shows.length > 1 ? 'Drag to reorder · the pane follows your order' : undefined}
    >
      {shows.length === 0 ? (
        <div className="lh-listen-empty">
          <EmptyState kind="follow" scene="gramophone" size="full" title="No shows yet" testId="listen-empty">
            Follow a show with the + beside Listen.
          </EmptyState>
        </div>
      ) : (
        <ul className="lh-listen-list" aria-label="Shows" {...reorder.containerProps}>
          {shows.map((show, index) => (
            <li key={show.id} className="lh-listen-row" data-testid="manage-row" {...reorder.rowProps(show.id, index)}>
              <button type="button" className="lh-listen-grip" aria-label={`Move ${show.title}. Arrow keys reorder.`} title="Drag to reorder" {...reorder.gripProps(show.id)}>
                <LineIcon name="grip" size={16} />
              </button>
              <button type="button" className="lh-listen-main" onClick={() => setView({ name: 'show', feedId: show.id })} aria-label={`Open ${show.title}`}>
                <ShowArt feed={show} size={56} />
                <span className="lh-listen-text">
                  <span className="lh-listen-title">{show.title}</span>
                </span>
              </button>
              <button type="button" className="lh-tool small" onClick={() => setLeaving(show)} aria-label={`Unfollow ${show.title}`}>
                Unfollow
              </button>
            </li>
          ))}
        </ul>
      )}
      <UnfollowShow feed={leaving} onClose={() => setLeaving(null)} />
    </ViewFrame>
  );
}
