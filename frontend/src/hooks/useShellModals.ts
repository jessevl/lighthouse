/**
 * @file useShellModals.ts
 * @description Open/closed state of the shell's modals (search, Add, the keyboard shortcut sheet; Settings is a route, components/settings/useSettingsRoute), each registered with the back stack so the Android/PWA back gesture closes the top layer.
 * Pulled out of routes/_app.tsx so the shell WPs edit separate files.
 * Used by: routes/_app.tsx, ShellModals.
 */
import { useCallback, useState } from 'react';
import { useBackGestureClose } from '@/hooks/useBackGestureClose';

/** 'link', 'find' and 'opml' are the Add tabs; 'rss', 'youtube', 'reddit' and 'podcasts' are older names that still open them. */
export type AddFeedTab = 'link' | 'find' | 'opml' | 'rss' | 'youtube' | 'reddit' | 'podcasts';

export function useShellModals() {
  const [searchOpen, setSearchOpen] = useState(false);
  const [addFeedOpen, setAddFeedOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [addFeedInitialTab, setAddFeedInitialTab] = useState<AddFeedTab>('link');
  const [addFeedInitialCategory, setAddFeedInitialCategory] = useState<string | undefined>(undefined);
  const [addFeedInitialUrl, setAddFeedInitialUrl] = useState<string | undefined>(undefined);

  const openSearch = useCallback(() => setSearchOpen(true), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  // `?` opens the sheet and closes it again.
  const toggleShortcuts = useCallback(() => setShortcutsOpen((open) => !open), []);
  const closeShortcuts = useCallback(() => setShortcutsOpen(false), []);
  /** `url` fills Paste a link (a link shared to the app, lib/launch-params). */
  const openAddFeed = useCallback((categoryId?: string, tab: AddFeedTab = 'link', url?: string) => {
    setAddFeedInitialTab(tab);
    setAddFeedInitialCategory(categoryId);
    setAddFeedInitialUrl(url);
    setAddFeedOpen(true);
  }, []);
  const closeAddFeed = useCallback(() => {
    setAddFeedOpen(false);
    setAddFeedInitialCategory(undefined);
    setAddFeedInitialUrl(undefined);
  }, []);

  useBackGestureClose(searchOpen, closeSearch);
  useBackGestureClose(addFeedOpen, closeAddFeed);
  useBackGestureClose(shortcutsOpen, closeShortcuts);

  return {
    searchOpen,
    addFeedOpen,
    shortcutsOpen,
    addFeedInitialTab,
    addFeedInitialCategory,
    addFeedInitialUrl,
    openSearch,
    closeSearch,
    openAddFeed,
    closeAddFeed,
    toggleShortcuts,
    closeShortcuts,
  };
}

export type ShellModalsState = ReturnType<typeof useShellModals>;
