/**
 * @file menus.ts
 * @description Which context menu is open, and the dialogs the menus ask for (edit a feed, unfollow, rename a folder). One store so any row, pane or button can open a menu and a single MenusHost renders it.
 * Used by: StoryList/EntryCard (article menu), panes (feed and folder menus), MenusHost.
 */
import { create } from 'zustand';
import type { Category, Entry, Feed, SavedView } from '@/types/api';

interface Anchor {
  /** Viewport coordinates of the pointer, or of the corner of the element for a keyboard open. */
  x: number;
  y: number;
  /** Gets focus back when the menu closes. */
  restoreFocus?: HTMLElement | null;
}

/** What the Mute dialog opens with: the story's title (offers its words), a word to start with, and the feed it came from. */
export interface MuteDraft {
  pattern?: string;
  title?: string;
  feedId?: string | null;
  /** Start scoped to the feed rather than every feed. */
  scope?: 'all' | 'feed';
  /** A video's title in Watch: the rule leaves out videos (this channel or all channels), not stories. */
  videos?: boolean;
}

export type OpenMenu =
  | ({ kind: 'entry'; entry: Entry; orderedIds: string[] } & Anchor)
  | ({ kind: 'feed'; feed: Feed } & Anchor)
  | ({ kind: 'folder'; category: Category } & Anchor)
  | ({ kind: 'view'; view: SavedView } & Anchor);

interface MenusState {
  open: OpenMenu | null;
  editFeed: Feed | null;
  unfollowFeed: Feed | null;
  renameFolder: Category | null;
  /** The folder whose Delete dialog is open. */
  deleteFolder: Category | null;
  /** A folder id to follow a site into; ShellModals opens Subscribe with it chosen and clears it. */
  followIn: string | null;
  /** The Mute dialog's start state; null is closed. */
  muteDraft: MuteDraft | null;
  /** The saved view whose Rename dialog is open. */
  renameView: SavedView | null;
  requestRenameView: (view: SavedView | null) => void;
  requestMute: (draft: MuteDraft | null) => void;
  openMenu: (menu: OpenMenu) => void;
  closeMenu: () => void;
  requestEditFeed: (feed: Feed | null) => void;
  requestUnfollow: (feed: Feed | null) => void;
  requestRenameFolder: (category: Category | null) => void;
  requestDeleteFolder: (category: Category | null) => void;
  requestFollowIn: (categoryId: string | null) => void;
}

export const useMenusStore = create<MenusState>((set) => ({
  open: null,
  editFeed: null,
  unfollowFeed: null,
  renameFolder: null,
  deleteFolder: null,
  followIn: null,
  muteDraft: null,
  renameView: null,
  requestRenameView: (view) => set({ renameView: view }),
  requestMute: (draft) => set({ muteDraft: draft }),
  openMenu: (menu) => set({ open: menu }),
  closeMenu: () => set({ open: null }),
  requestEditFeed: (feed) => set({ editFeed: feed }),
  requestUnfollow: (feed) => set({ unfollowFeed: feed }),
  requestRenameFolder: (category) => set({ renameFolder: category }),
  requestDeleteFolder: (category) => set({ deleteFolder: category }),
  requestFollowIn: (categoryId) => set({ followIn: categoryId }),
}));

/** Where a menu opens for a mouse or touch event, or, from the keyboard (no coordinates), at the corner of the element. */
export function anchorFromEvent(event: { clientX: number; clientY: number; currentTarget: EventTarget | null; detail?: number }): Anchor {
  const target = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  if (event.clientX === 0 && event.clientY === 0 && target) {
    const rect = target.getBoundingClientRect();
    return { x: rect.left + 24, y: rect.top + Math.min(rect.height, 40), restoreFocus: target };
  }
  return { x: event.clientX, y: event.clientY, restoreFocus: target };
}
