/**
 * @file MoreList.tsx
 * @description The one More list of the story bar, drawn two ways from the same `MoreEntry[]`: `MoreMenu`, a desktop menu at a point (under the More button, or at the pointer for a right-click in the story), and `MoreSheet`, the phone's bottom sheet. `StoryMoreMenu` and `StoryMoreSheet` add the story: they build the rows with `moreItems()` and run each one against the reader-bar session. The generic `MoreItem` type (lib/story-actions) is shared with the EPUB and PDF capsules.
 * Used by: StoryBar, StorySheets; the right-click menu of an open story.
 */
/* eslint-disable react-refresh/only-export-components -- the list exports its row builders beside the component; hot reload falls back to a full reload */
import { useCallback, type ReactNode } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { PhoneSheet, SheetRow } from '@/components/shell/mobile/PhoneSheet';
import { queueEntries } from '@/lib/listen-queue';
import { useIsReadLater } from '@/lib/read-later';
import { isSep, moreItems, type DroppableId, type MoreEntry, type StoryActionState, type StorySurface } from '@/lib/story-actions';
import type { ReaderBarSession } from '@/stores/readerBar';

interface MoreMenuProps {
  items: MoreEntry[];
  /** Viewport coordinates: under the More button, or the pointer. */
  x: number;
  y: number;
  ariaLabel?: string;
  restoreFocus?: HTMLElement | null;
  /** The More button, when it toggles the menu itself. */
  toggleAnchor?: HTMLElement | null;
  onSelect: (id: string) => void;
  onClose: () => void;
}

export function MoreMenu({ items, x, y, ariaLabel = 'More', restoreFocus, toggleAnchor, onSelect, onClose }: MoreMenuProps) {
  const nodes: MenuNode[] = items.map((entry, index) => {
    if (isSep(entry)) return { type: 'sep' as const };
    const shortcut = entry.shortcut ?? (entry.value !== undefined ? String(entry.value) : undefined);
    return {
      type: 'item' as const,
      id: entry.id || `row${index}`,
      label: entry.label,
      icon: <LineIcon name={entry.icon} size={16} />,
      shortcut,
      checked: entry.checked,
      danger: entry.danger,
      disabled: entry.disabled,
      onSelect: () => onSelect(entry.id),
    };
  });
  return <Menu nodes={nodes} ariaLabel={ariaLabel} x={x} y={y} restoreFocus={restoreFocus} toggleAnchor={toggleAnchor} onClose={onClose} />;
}

interface MoreSheetProps {
  open: boolean;
  /** The story header (thumbnail and title) above the rows. */
  header?: ReactNode;
  items: MoreEntry[];
  label?: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}

export function MoreSheet({ open, header, items, label = 'Story actions', onSelect, onClose }: MoreSheetProps) {
  return (
    <PhoneSheet open={open} onClose={onClose} label={label}>
      {header}
      <div className="lh-lis">
        {items.map((entry, index) =>
          isSep(entry) ? (
            <div key={`sep${index}`} className="lh-lsep" role="separator" />
          ) : (
            <SheetRow
              key={entry.id}
              icon={<LineIcon name={entry.icon} size={18} />}
              label={entry.label}
              value={entry.value}
              on={entry.checked}
              onClick={() => {
                if (entry.disabled) return;
                onClose();
                onSelect(entry.id);
              }}
            />
          ),
        )}
      </div>
    </PhoneSheet>
  );
}

/** What the rows need to know, read off the session and the Read later list. */
export function storyActionState(session: ReaderBarSession, readLater: boolean): StoryActionState {
  return {
    isUnread: session.isUnread,
    readLater,
    isListening: session.isListening,
    isReaderView: session.isReaderView,
    canUseReaderView: session.canUseReaderView,
    hasComments: session.hasComments,
    canListen: session.canListen,
    commentCount: session.commentCount,
  };
}

/** Runs a row of the More list (or the same id from the bar) against the session. */
export function runStoryAction(id: string, session: ReaderBarSession, onOpenFeed?: (feedId: string) => void): void {
  const { actions, entry } = session;
  switch (id) {
    case 'listen': return actions.listen();
    case 'readerview': return actions.toggleReaderView();
    case 'discussion': return actions.toggleDiscussion();
    case 'readlater': return actions.toggleReadLater();
    case 'share': return actions.share();
    case 'toggleRead': return actions.toggleRead();
    case 'openOriginal': return actions.openOriginal();
    case 'refetch': return actions.refreshReaderView();
    case 'queue': return actions.queueListen ? actions.queueListen() : void queueEntries([entry]);
    case 'details': return actions.toggleStoryPanel();
    case 'fullView': return actions.fullView?.();
    case 'close': return actions.close();
    case 'feed': return onOpenFeed?.(entry.feed_id);
  }
}

interface StoryMoreProps {
  session: ReaderBarSession;
  hidden: DroppableId[];
  surface: StorySurface;
  onSelectDone?: () => void;
  onOpenFeed?: (feedId: string) => void;
}

function useStoryRows({ session, hidden, surface, onOpenFeed }: StoryMoreProps) {
  const readLater = useIsReadLater(session.entry.id);
  const rows = moreItems({ state: storyActionState(session, readLater), hidden, surface: session.surface ?? surface, lifted: session.lifted, feedTitle: onOpenFeed ? session.entry.feed?.title : undefined }).map((row) =>
    !isSep(row) && row.id === 'fullView' && !session.actions.fullView ? { ...row, disabled: true } : row,
  );
  const run = useCallback((id: string) => runStoryAction(id, session, onOpenFeed), [session, onOpenFeed]);
  return { rows, run };
}

/** The desktop More menu for the open story, at a point. A right-click in the story calls this with the pointer. */
export function StoryMoreMenu({ x, y, restoreFocus, toggleAnchor, onClose, ...rest }: StoryMoreProps & { x: number; y: number; restoreFocus?: HTMLElement | null; toggleAnchor?: HTMLElement | null; onClose: () => void }) {
  const { rows, run } = useStoryRows(rest);
  return <MoreMenu items={rows} x={x} y={y} restoreFocus={restoreFocus} toggleAnchor={toggleAnchor} onSelect={run} onClose={onClose} />;
}

/** The phone's actions sheet for the open story. */
export function StoryMoreSheet({ open, header, onClose, ...rest }: StoryMoreProps & { open: boolean; header?: ReactNode; onClose: () => void }) {
  const { rows, run } = useStoryRows(rest);
  return <MoreSheet open={open} header={header} items={rows} onSelect={run} onClose={onClose} />;
}
