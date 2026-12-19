/**
 * @file FeedContextMenu.tsx
 * @description The feed and folder menus: "Feed · name", Mark all as read, Refresh now, Pin to the sidebar (the pane's Pinned section), Move to folder, Rename, the ten hues, Feed settings, and Unfollow last. The same feed items are the "<Feed> ›" submenu of the article menu (useFeedMenuNodes). Unfollow asks first in an in-app dialog (MenusHost), never window.confirm.
 * Used by: MenusHost, EntryContextMenu.
 */
/* eslint-disable react-refresh/only-export-components -- the menu builders export beside the components that open them; hot reload falls back to a full reload */
import { LineIcon } from '@/icons/LineIcon';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { useFeedHue, useFolderHue, useHuesStore } from '@/stores/hues';
import { orderedFolderIds, useFeedsStore } from '@/stores/feeds';
import { useMenusStore } from '@/stores/menus';
import { openFolderReorder } from '@/stores/feedsView';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { isFeedPinned, togglePinnedFeed } from '@/lib/pinned-feeds';
import type { Category, Feed } from '@/types/api';

const icon = (name: Parameters<typeof LineIcon>[0]['name']) => <LineIcon name={name} size={18} />;

/** The feed's menu items, from the "Feed · name" label to Unfollow. */
export function useFeedMenuNodes(feed: Feed): MenuNode[] {
  const hue = useFeedHue(feed.id);
  const setFeedHue = useHuesStore((s) => s.setFeedHue);
  const markFeedAsRead = useFeedsStore((s) => s.markFeedAsRead);
  const refreshFeed = useFeedsStore((s) => s.refreshFeed);
  const requestEditFeed = useMenusStore((s) => s.requestEditFeed);
  const requestUnfollow = useMenusStore((s) => s.requestUnfollow);
  const pinned = isFeedPinned(feed.id);
  const edit = () => requestEditFeed(feed);

  return [
    { type: 'label', label: `Feed · ${feed.title}` },
    { type: 'item', id: 'feed-read', label: 'Mark all as read', icon: icon('markallread'), shortcut: '⇧A', onSelect: () => void markFeedAsRead(feed.id) },
    { type: 'item', id: 'feed-refresh', label: 'Refresh now', icon: icon('refresh'), onSelect: () => void refreshFeed(feed.id) },
    {
      type: 'item',
      id: 'feed-open-site',
      label: 'Open site',
      icon: icon('opentab'),
      disabled: !feed.site_url,
      href: feed.site_url ?? '',
    },
    {
      type: 'item',
      id: 'feed-pin',
      label: pinned ? 'Unpin from the sidebar' : 'Pin to the sidebar',
      icon: icon(pinned ? 'unpin' : 'pin'),
      onSelect: () => togglePinnedFeed(feed.id),
    },
    { type: 'item', id: 'feed-move', label: 'Move to folder…', icon: icon('moveto'), onSelect: edit },
    { type: 'item', id: 'feed-rename', label: 'Rename', icon: icon('rename'), onSelect: edit },
    { type: 'hues', label: 'Feed color', value: hue, onPick: (picked) => setFeedHue(feed.id, picked) },
    { type: 'item', id: 'feed-settings', label: 'Feed settings', icon: icon('settings'), onSelect: edit },
    { type: 'sep' },
    { type: 'item', id: 'feed-unfollow', label: 'Unfollow', icon: icon('trash'), danger: true, onSelect: () => requestUnfollow(feed) },
  ];
}

/** The folder's menu items: Follow a site here, Mark all as read, Rename, Move up / down, Show in Today, the hues, and Delete folder… (which asks what to do with its feeds). */
export function useFolderMenuNodes(category: Category): MenuNode[] {
  const hue = useFolderHue(category.id);
  const setFolderHue = useHuesStore((s) => s.setFolderHue);
  const markCategoryAsRead = useFeedsStore((s) => s.markCategoryAsRead);
  const moveCategory = useFeedsStore((s) => s.moveCategory);
  const setCategoryShownInToday = useFeedsStore((s) => s.setCategoryShownInToday);
  const categories = useFeedsStore((s) => s.categories);
  const requestRenameFolder = useMenusStore((s) => s.requestRenameFolder);
  const requestDeleteFolder = useMenusStore((s) => s.requestDeleteFolder);
  const requestFollowIn = useMenusStore((s) => s.requestFollowIn);
  const isMobile = useIsMobile();
  const touchShell = isMobile;
  const shown = !category.hide_globally;
  const order = orderedFolderIds(categories);
  const at = order.indexOf(category.id);
  return [
    { type: 'label', label: `Folder · ${category.title}` },
    { type: 'item', id: 'folder-follow', label: 'Follow a site here', icon: icon('follow'), onSelect: () => requestFollowIn(category.id) },
    { type: 'item', id: 'folder-read', label: 'Mark all as read', icon: icon('markallread'), shortcut: '⇧A', onSelect: () => void markCategoryAsRead(category.id) },
    { type: 'item', id: 'folder-rename', label: 'Rename', icon: icon('rename'), onSelect: () => requestRenameFolder(category) },
    { type: 'item', id: 'folder-up', label: 'Move up', icon: icon('moveup'), shortcut: '⌥↑', disabled: at <= 0, onSelect: () => void moveCategory(category.id, -1).catch(() => {}) },
    { type: 'item', id: 'folder-down', label: 'Move down', icon: icon('movedown'), shortcut: '⌥↓', disabled: at < 0 || at >= order.length - 1, onSelect: () => void moveCategory(category.id, 1).catch(() => {}) },
    // Touch has no drag in the pane, so the phone reorders folders in a sheet instead.
    ...(touchShell ? [{ type: 'item' as const, id: 'folder-reorder', label: 'Reorder folders', icon: icon('sort'), onSelect: () => openFolderReorder() }] : []),
    {
      type: 'item',
      id: 'folder-today',
      label: 'Show in Today',
      // The check mark is the switch: present when on, an empty slot when off.
      icon: shown ? icon('complete') : <span className="inline-block size-[18px]" aria-hidden="true" />,
      onSelect: () => void setCategoryShownInToday(category.id, !shown).catch(() => {}),
    },
    { type: 'hues', label: 'Folder color', value: hue, onPick: (picked) => setFolderHue(category.id, picked) },
    { type: 'sep' },
    { type: 'item', id: 'folder-delete', label: 'Delete folder…', icon: icon('trash'), danger: true, onSelect: () => requestDeleteFolder(category) },
  ];
}

interface MenuAt {
  x: number;
  y: number;
  onClose: () => void;
  restoreFocus?: HTMLElement | null;
}

export function FeedContextMenu({ feed, ...at }: MenuAt & { feed: Feed }) {
  const nodes = useFeedMenuNodes(feed);
  return <Menu nodes={nodes} ariaLabel={feed.title} {...at} />;
}

export function FolderContextMenu({ category, ...at }: MenuAt & { category: Category }) {
  const nodes = useFolderMenuNodes(category);
  return <Menu nodes={nodes} ariaLabel={category.title} {...at} />;
}
