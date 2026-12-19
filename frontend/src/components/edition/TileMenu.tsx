/**
 * @file TileMenu.tsx
 * @description The menu of a story tile on Today: the favicon and title, the "Why here" line, Open, Read later, then "Lead with this", "Hold for tomorrow" and "Fewer like this". It opens on a right click, on a 500 ms press of a finger or pen that has not moved, and on the ContextMenu key or Shift+F10 on the focused headline. Lead and Hold are left out on a past issue.
 * `useTileMenu` gives the tile its handlers and the menu element; the press listens on `window` while a finger is down, so a swipe that the page drag takes over (it captures the pointer) still cancels it.
 * Used by: templates/parts.tsx (StoryPanel).
 */
/* eslint-disable react-refresh/only-export-components -- the long-press constant and useTileMenu hook belong to the tile menu and are imported from here (hot reload falls back to a full reload) */
import { useEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { FeedIcon } from '@/components/feeds/FeedIcon';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { LineIcon } from '@/icons/LineIcon';
import { cardToEntry } from '@/lib/edition/card';
import type { StoryCard } from '@/lib/edition/types';
import { whyHere } from '@/lib/edition/why';
import { toggleReadLater, useIsReadLater } from '@/lib/read-later';
import { useEditionStore } from '@/stores/edition';
import { useFeedsStore } from '@/stores/feeds';

/** How long a finger rests before the menu opens. */
export const LONG_PRESS_MS = 500;
/** A finger that moves farther than this is scrolling or swiping, not pressing. */
const PRESS_SLOP = 8;

const icon = (name: Parameters<typeof LineIcon>[0]['name']) => <LineIcon name={name} size={18} />;

interface TileMenuProps {
  card: StoryCard;
  x: number;
  y: number;
  onOpen(storyId: string): void;
  onClose(): void;
  restoreFocus: HTMLElement | null;
}

export function TileMenu({ card, x, y, onOpen, onClose, restoreFocus }: TileMenuProps) {
  const binding = useEditionStore((s) => s.binding);
  const pastIssue = useEditionStore((s) => s.issue !== null);
  const entry = useEditionStore((s) => s.entries.get(card.id));
  const iconId = useFeedsStore((s) => s.feeds.find((f) => f.id === card.feedId)?.icon?.icon_id);
  const kept = useIsReadLater(card.id);
  const finished = useEditionStore((s) => s.meta?.finishedFeeds.includes(card.feedId) ?? false);
  const store = useEditionStore.getState();

  const section = binding?.sections.find((s) => s.storyIds.includes(card.id));
  const why = whyHere({ card, section, binding, finished });

  const nodes: MenuNode[] = [
    { type: 'header', icon: <span className="lh-menu-fav"><FeedIcon feedId={card.feedId} iconId={iconId} size={22} /></span>, label: card.title },
    { type: 'label', label: why },
    { type: 'item', id: 'open', label: 'Open', icon: icon('open'), onSelect: () => onOpen(card.id) },
    { type: 'item', id: 'later', label: 'Read later', icon: icon('readlater'), checked: kept, onSelect: () => void toggleReadLater(entry ?? cardToEntry(card)) },
    { type: 'sep' },
    ...(pastIssue
      ? []
      : ([
          { type: 'item', id: 'lead', label: 'Lead with this', icon: icon('lead'), onSelect: () => void store.leadWith(card.id) },
          { type: 'item', id: 'hold', label: 'Hold for tomorrow', icon: icon('upcoming'), onSelect: () => void store.holdForTomorrow(card.id) },
        ] as MenuNode[])),
    { type: 'item', id: 'fewer', label: 'Fewer like this', hint: `Fewer from ${card.feedTitle} in Today`, icon: icon('fewer'), onSelect: () => void store.fewerLikeThis(card.id) },
  ];

  return <Menu nodes={nodes} ariaLabel={`Story: ${card.title}`} x={x} y={y} onClose={onClose} restoreFocus={restoreFocus} />;
}

/** The handlers to spread on the tile's `<article>`, and the menu to render inside it. */
export function useTileMenu(card: StoryCard, onOpen: (storyId: string) => void): { handlers: Pick<HTMLAttributes<HTMLElement>, 'onContextMenu' | 'onPointerDown' | 'onKeyDown' | 'onClickCapture'>; menu: ReactNode } {
  const [at, setAt] = useState<{ x: number; y: number; restore: HTMLElement | null } | null>(null);
  const press = useRef<{ stop: () => void } | null>(null);
  // A press that opened the menu must not also open the story when the finger lifts.
  const swallow = useRef(false);

  useEffect(() => () => press.current?.stop(), []);

  const open = (x: number, y: number, restore: HTMLElement | null) => setAt({ x, y, restore });

  const onContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    open(event.clientX, event.clientY, event.currentTarget.querySelector<HTMLElement>('.ed-hl'));
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse' || !event.isPrimary || !event.currentTarget.contains(event.target as Node)) return;
    press.current?.stop();
    const start = { x: event.clientX, y: event.clientY };
    const restore = event.currentTarget.querySelector<HTMLElement>('.ed-hl');
    const timer = setTimeout(() => {
      stop();
      swallow.current = true;
      setTimeout(() => (swallow.current = false), 600);
      open(start.x, start.y, restore);
    }, LONG_PRESS_MS);
    const move = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > PRESS_SLOP) stop();
    };
    function stop() {
      clearTimeout(timer);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', stop, true);
      window.removeEventListener('pointercancel', stop, true);
      press.current = null;
    }
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', stop, true);
    window.addEventListener('pointercancel', stop, true);
    press.current = { stop };
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const head = (event.target as HTMLElement).closest<HTMLElement>('.ed-hl');
    if (!head || !(event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) return;
    event.preventDefault();
    const r = head.getBoundingClientRect();
    open(r.left + 8, r.bottom, head);
  };

  const onClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    if (!swallow.current) return;
    swallow.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  return {
    handlers: { onContextMenu, onPointerDown, onKeyDown, onClickCapture },
    menu: at ? <TileMenu card={card} x={at.x} y={at.y} onOpen={onOpen} onClose={() => setAt(null)} restoreFocus={at.restore} /> : null,
  };
}
