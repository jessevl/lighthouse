/**
 * @file EntryContextMenu.tsx
 * @description The article menu: the story's favicon and title, a quick row of three (Read later, Listen, Share), Mark as read, Mark everything above as read, Open original, Reader view, Copy link, Discussion, and the feed's own items one level down. "Hide stories like this" is not drawn here: nothing backs it.
 * Used by: MenusHost (opened from list rows).
 */
import { api } from '@/api/client';
import { hasCommentsAvailable, isHackerNewsUrl, isRedditUrl } from '@/api/comments';
import { FeedIcon } from '@/components/feeds/FeedIcon';
import { useFeedMenuNodes } from '@/components/feeds/FeedContextMenu';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { LineIcon } from '@/icons/LineIcon';
import { idsAbove, idsBelow } from '@/lib/entry-actions';
import { queueEntries } from '@/lib/listen-queue';
import { toggleReadLater, useIsReadLater } from '@/lib/read-later';
import { useEntriesStore } from '@/stores/entries';
import { useCanSpeak } from '@/stores/ai';
import { useFeedsStore } from '@/stores/feeds';
import { suggestWords } from '@/lib/mute-rules';
import { useMenusStore } from '@/stores/menus';
import { useToastsStore } from '@/stores/toasts';
import type { Entry, Feed } from '@/types/api';

const icon = (name: Parameters<typeof LineIcon>[0]['name']) => <LineIcon name={name} size={18} />;

function say(message: string) {
  useToastsStore.getState().push({ message, durationMs: 3000 });
}

async function share(entry: Entry) {
  try {
    if (navigator.share) {
      await navigator.share({ title: entry.title, url: entry.url });
      return;
    }
    await navigator.clipboard.writeText(entry.url);
    say('Link copied');
  } catch {
    // dismissed by the person, or no clipboard: nothing to report
  }
}

async function fetchFullArticle(entry: Entry) {
  try {
    const full = await api.fetchOriginalContent(entry.id, true);
    useEntriesStore.setState((s) => ({
      entries: s.entries.map((e) => (e.id === entry.id ? { ...e, content: full.content } : e)),
      selectedEntry: s.selectedEntry?.id === entry.id ? { ...s.selectedEntry, content: full.content } : s.selectedEntry,
    }));
    say('Fetched the full article');
  } catch {
    say('Could not fetch the full article');
  }
}

function discussionLabel(url: string): string {
  if (isHackerNewsUrl(url)) return 'Discussion on Hacker News';
  if (isRedditUrl(url)) return 'Discussion on Reddit';
  return 'Discussion';
}

interface EntryContextMenuProps {
  entry: Entry;
  orderedIds: string[];
  x: number;
  y: number;
  onClose: () => void;
  restoreFocus?: HTMLElement | null;
}

export function EntryContextMenu({ entry: opened, orderedIds, ...at }: EntryContextMenuProps) {
  // The live copy, so the Read later mark and the read mark follow the list while the menu is open.
  const entry = useEntriesStore((s) => s.entries.find((e) => e.id === opened.id)) ?? opened;
  const openId = useEntriesStore((s) => s.selectedEntry?.id);
  const feed: Feed | undefined = useFeedsStore((s) => s.feeds.find((f) => f.id === entry.feed_id));
  const kept = useIsReadLater(opened.id);
  const canListen = useCanSpeak(entry);
  const feedNodes = useFeedMenuNodes(feed ?? (entry.feed as unknown as Feed));
  const store = useEntriesStore.getState();
  const unread = entry.status === 'unread';
  const above = idsAbove(orderedIds, entry.id);
  const aboveUnread = store.entries.filter((e) => above.includes(e.id) && e.status === 'unread').length;
  const below = idsBelow(orderedIds, entry.id);
  const belowUnread = store.entries.filter((e) => below.includes(e.id) && e.status === 'unread').length;
  // The keys act on the open story, so they are only drawn on that story's menu.
  const keyed = openId === entry.id;

  const nodes: MenuNode[] = [
    { type: 'header', icon: <span className="lh-menu-fav"><FeedIcon feedId={entry.feed_id} iconId={entry.feed?.icon?.icon_id} size={22} /></span>, label: entry.title },
    {
      type: 'quick',
      items: [
        { id: 'later', label: 'Read later', icon: icon('readlater'), pressed: kept, onSelect: () => void toggleReadLater(entry) },
        ...(canListen ? [{ id: 'listen', label: 'Listen', icon: icon('listen'), onSelect: () => { if (queueEntries([entry]) > 0) say('Added to your listening queue'); } }] : []),
        { id: 'share', label: 'Share', icon: icon('share'), onSelect: () => void share(entry) },
      ],
    },
    unread
      ? { type: 'item', id: 'read', label: 'Mark as read', icon: icon('complete'), shortcut: keyed ? 'M' : undefined, onSelect: () => void store.markAsRead(entry.id) }
      : { type: 'item', id: 'read', label: 'Mark as unread', icon: icon('unread'), shortcut: keyed ? 'M' : undefined, onSelect: () => void store.markAsUnread(entry.id) },
    {
      type: 'item',
      id: 'above',
      label: 'Mark everything above as read',
      icon: icon('markallread'),
      disabled: aboveUnread === 0,
      shortcut: keyed ? '⇧K' : undefined,
      onSelect: () => void store.markAllAsRead(above, `Marked ${aboveUnread} ${aboveUnread === 1 ? 'story' : 'stories'} above read`),
    },
    {
      type: 'item',
      id: 'below',
      label: 'Mark everything below as read',
      icon: icon('markallread'),
      disabled: belowUnread === 0,
      shortcut: keyed ? '⇧J' : undefined,
      onSelect: () => void store.markAllAsRead(below, `Marked ${belowUnread} ${belowUnread === 1 ? 'story' : 'stories'} below read`),
    },
    { type: 'item', id: 'original', label: 'Open original', icon: icon('openoriginal'), shortcut: keyed ? 'V' : undefined, href: entry.url },
    { type: 'item', id: 'fetch', label: 'Reader view', icon: icon('readerview'), onSelect: () => void fetchFullArticle(entry) },
    {
      type: 'item',
      id: 'copy',
      label: 'Copy link',
      icon: icon('copylink'),
      onSelect: () => void navigator.clipboard?.writeText(entry.url).then(() => say('Link copied'), () => say('Could not copy the link')),
    },
  ];
  if (entry.comments_url && hasCommentsAvailable(entry)) {
    nodes.push({ type: 'item', id: 'discussion', label: discussionLabel(entry.comments_url), icon: icon('discussion'), href: entry.comments_url });
  }
  // The selected text on the page, else the title's most telling word, starts the rule.
  const selected = (typeof window !== 'undefined' ? window.getSelection()?.toString() ?? '' : '').trim().slice(0, 80);
  const word = selected || suggestWords(entry.title, 1)[0] || '';
  const isArticle = (feed?.kind ?? entry.feed?.kind ?? 'articles') === 'articles';
  if (isArticle) {
    const draft = { title: entry.title, feedId: entry.feed_id, pattern: word };
    nodes.push(
      { type: 'sep' },
      { type: 'item', id: 'mute', label: word ? `Mute “${word.length > 24 ? `${word.slice(0, 23)}…` : word}”…` : 'Mute a word…', icon: icon('hide'), onSelect: () => useMenusStore.getState().requestMute(draft) },
      { type: 'item', id: 'mute-feed', label: 'Mute in this feed…', icon: icon('hide'), onSelect: () => useMenusStore.getState().requestMute({ ...draft, scope: 'feed' }) },
    );
  }
  if (feed || entry.feed) {
    nodes.push(
      { type: 'sep' },
      { type: 'item', id: 'feed', label: feed?.title ?? entry.feed?.title ?? 'Feed', icon: icon('feeds'), submenu: feedNodes, submenuLabel: `Feed · ${feed?.title ?? entry.feed?.title ?? ''}` },
    );
  }

  return <Menu nodes={nodes} ariaLabel="Article actions" {...at} />;
}
