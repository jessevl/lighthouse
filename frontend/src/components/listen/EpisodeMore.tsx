/**
 * @file EpisodeMore.tsx
 * @description The "more" button of an episode row and its menu: Play next (right after what is on air), Play last (the end of Up next) and Play now; for an episode already in Up next, Remove from Up next instead of the two placing choices' duplicates. One menu on every episode row: New, a show page, History and search results. Choices say what they did in a toast.
 * Used by: NewView, ShowPage, History, SearchModal.
 */
import { useRef, useState } from 'react';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { LineIcon } from '@/icons/LineIcon';
import { playNow } from '@/lib/player/api';
import { playLast, playNext } from './episodeQueue';
import { useMediaStore } from '@/stores/media';
import type { Entry } from '@/types/api';

export function EpisodeMore({ entry, className = 'lh-listen-ico', onDone }: { entry: Entry; className?: string; onDone?: () => void }) {
  const [at, setAt] = useState<{ x: number; y: number; opener: HTMLButtonElement | null } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const queued = useMediaStore((s) => s.upNext.find((i) => i.kind === 'episode' && i.entry_id === entry.id) ?? null);
  const nodes: MenuNode[] = [
    { type: 'item', id: 'next', label: 'Play next', icon: <LineIcon name="upnext" size={16} />, onSelect: () => { playNext(entry); onDone?.(); }, attrs: { 'data-testid': 'ep-play-next' } },
    { type: 'item', id: 'last', label: 'Play last', icon: <LineIcon name="plus" size={16} />, onSelect: () => { playLast(entry); onDone?.(); }, attrs: { 'data-testid': 'ep-play-last' } },
    { type: 'item', id: 'now', label: 'Play now', icon: <LineIcon name="playsolid" size={14} />, onSelect: () => { playNow('episode', entry); onDone?.(); } },
    ...(queued ? ([{ type: 'sep' }, { type: 'item', id: 'remove', label: 'Remove from Up next', icon: <LineIcon name="close" size={14} />, onSelect: () => void useMediaStore.getState().remove(queued.id) }] as MenuNode[]) : []),
  ];
  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={`More for ${entry.title}`}
        title="Play next, Play last"
        aria-haspopup="menu"
        aria-expanded={at !== null}
        data-testid="ep-more"
        onClick={() => {
          if (at) return setAt(null);
          const r = button.current?.getBoundingClientRect();
          setAt({ x: r ? r.right - 200 : 0, y: r ? r.bottom + 4 : 0, opener: button.current });
        }}
      >
        <LineIcon name="more" size={17} inherit />
      </button>
      {at ? <Menu nodes={nodes} ariaLabel={`${entry.title} options`} x={at.x} y={at.y} onClose={() => setAt(null)} restoreFocus={at.opener} toggleAnchor={at.opener} /> : null}
    </>
  );
}
