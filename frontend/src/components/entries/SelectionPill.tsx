/**
 * @file SelectionPill.tsx
 * @description The pill that rises over the list while stories are picked: a count chip that clears the selection, then Mark read, Read later, Listen to N and More. It sits 20px above the bottom edge of the list and rises with the spring.
 * Used by: EntryList.
 */
import { useState } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { useAiCan } from '@/stores/ai';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { readLaterPlan } from '@/lib/entry-actions';
import { queueEntries } from '@/lib/listen-queue';
import { useReadLaterStore } from '@/stores/readLater';
import { useEntriesStore } from '@/stores/entries';
import { useSelectionStore } from '@/stores/selection';
import { useToastsStore } from '@/stores/toasts';
import '@/components/ui/menus.css';

function say(message: string) {
  useToastsStore.getState().push({ message, durationMs: 3000 });
}

export function SelectionPill() {
  const selectedIds = useSelectionStore((s) => s.selectedIds);
  const clear = useSelectionStore((s) => s.clear);
  const entries = useEntriesStore((s) => s.entries);
  const [more, setMore] = useState<{ x: number; y: number; opener: HTMLElement } | null>(null);
  const canListen = useAiCan('voice');
  const count = selectedIds.size;
  if (count === 0) return null;

  const picked = entries.filter((e) => selectedIds.has(e.id));
  const ids = picked.map((e) => e.id);
  const store = useEntriesStore.getState();
  const noun = count === 1 ? 'story' : 'stories';

  const markRead = () => {
    void store.markAllAsRead(ids, `Marked ${count} ${noun} read`);
    clear();
  };
  const later = () => {
    const { kept, setMany } = useReadLaterStore.getState();
    const { targets, keeping } = readLaterPlan(picked, ids, kept);
    void setMany(targets, keeping).then(() => say(keeping ? `Kept ${targets.length} ${targets.length === 1 ? 'story' : 'stories'} for later` : `Removed ${targets.length} ${targets.length === 1 ? 'story' : 'stories'} from Read later`));
    clear();
  };
  const listen = () => {
    const added = queueEntries(picked);
    say(added > 0 ? `Added ${added} ${added === 1 ? 'story' : 'stories'} to your queue` : 'Nothing to read aloud in these');
    clear();
  };

  const moreNodes: MenuNode[] = [
    {
      type: 'item',
      id: 'unread',
      label: 'Mark unread',
      icon: <LineIcon name="unread" size={18} />,
      onSelect: () => {
        void store.markEntriesUnread(ids);
        clear();
      },
    },
  ];

  return (
    <div className="lh-bar" role="toolbar" aria-label={`${count} ${noun} selected`} data-testid="selection-pill">
      <button type="button" className="lh-bb" aria-label="Clear selection" style={{ padding: '0 8px 0 4px' }} onClick={clear}>
        <span className="lh-bb-count" data-testid="selection-count">
          {count}
        </span>
        <span>selected</span>
        <LineIcon name="clearsel" size={16} />
      </button>
      <span className="lh-vsep" />
      <button type="button" className="lh-bb" onClick={markRead}>
        <LineIcon name="complete" size={20} />
        Mark read
      </button>
      <button type="button" className="lh-bb" onClick={later}>
        <LineIcon name="readlater" size={20} />
        Read later
      </button>
      {canListen ? (
        <button type="button" className="lh-bb" onClick={listen}>
          <LineIcon name="listen" size={20} />
          Listen to {count}
        </button>
      ) : null}
      <button
        type="button"
        className="lh-bb"
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={more !== null}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setMore({ x: rect.left, y: rect.top - 120, opener: event.currentTarget });
        }}
      >
        <LineIcon name="more" size={20} />
      </button>
      {more ? <Menu nodes={moreNodes} ariaLabel="More actions" x={more.x} y={more.y} restoreFocus={more.opener} onClose={() => setMore(null)} /> : null}
    </div>
  );
}
