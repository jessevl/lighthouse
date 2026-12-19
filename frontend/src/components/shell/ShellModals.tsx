/**
 * @file ShellModals.tsx
 * @description The modals the shell opens: search, add feed, and the keyboard shortcut sheet (`?`, desktop only); Settings is a route, not a modal. Their open state lives in useShellModals.
 * Add takes its scope from the view on screen: opened in Listen or Watch, its OPML import makes shows or channels.
 * Used by: routes/_app.tsx.
 */
import { useCallback, useEffect } from 'react';
import { useMenusStore } from '@/stores/menus';
import { SearchModal } from '@/components/search/SearchModal';
import { SubscribeDialog } from '@/components/feeds/SubscribeDialog';
import { scopeFor } from '@/components/feeds/addModel';
import { ShareLinkDialog } from '@/components/feeds/ShareLinkDialog';
import { ShortcutSheet } from './ShortcutSheet';
import type { ShellModalsState } from '@/hooks/useShellModals';
import type { ViewSelection } from '@/hooks/useViewNavigation';
import { useBooksStore } from '@/stores/books';
import { useMediaStore } from '@/stores/media';
import type { Book, Category, Entry, Feed } from '@/types/api';

interface ShellModalsProps {
  modals: ShellModalsState;
  feeds: Feed[];
  categories: Category[];
  onSelectEntry: (entry: Entry) => void;
  onSelectView: (view: ViewSelection) => void;
  /** The view on screen; the search palette starts on Books in the Books view, and Add is scoped to Listen or Watch there. */
  mediaType?: string;
}

export function ShellModals({ modals, feeds, categories, onSelectEntry, onSelectView, mediaType }: ShellModalsProps) {
  const handleOpenBook = useCallback((book: Book) => {
    onSelectView({ mediaType: 'books' });
    useBooksStore.getState().openReader(book);
  }, [onSelectView]);

  // After adding a show or channel (and "Open" on a search result): select the section, then its page.
  const handleOpenMedia = useCallback((kind: 'show' | 'channel', feedId: string) => {
    if (kind === 'show') {
      onSelectView({ mediaType: 'listen' });
      useMediaStore.getState().setListenView({ name: 'show', feedId });
    } else {
      onSelectView({ mediaType: 'watch' });
      useMediaStore.getState().setWatchView({ name: 'channel', feedId });
    }
  }, [onSelectView]);
  const handleOpenVideo = useCallback((entryId: string) => {
    onSelectView({ mediaType: 'watch' });
    useMediaStore.getState().setWatchView({ name: 'video', entryId });
  }, [onSelectView]);

  const handleSearchYouTube = useCallback((query: string) => {
    onSelectView({ mediaType: 'watch' });
    useMediaStore.getState().setWatchView({ name: 'search', query });
  }, [onSelectView]);

  // "Follow a site here" in a folder menu: open Subscribe with that folder chosen.
  const followIn = useMenusStore((s) => s.followIn);
  const { openAddFeed } = modals;
  useEffect(() => {
    if (followIn == null) return;
    openAddFeed(followIn, 'link');
    useMenusStore.getState().requestFollowIn(null);
  }, [followIn, openAddFeed]);

  return (
    <>
      <SearchModal
        isOpen={modals.searchOpen}
        onClose={modals.closeSearch}
        mediaType={mediaType}
        onSelectEntry={onSelectEntry}
        feeds={feeds}
        categories={categories}
        onOpenBook={handleOpenBook}
        onOpenVideo={handleOpenVideo}
        onSearchYouTube={handleSearchYouTube}
        onSelectFeed={(feedId) => onSelectView({ feedId, categoryId: null, starred: false, status: 'all' })}
        onSelectCategory={(categoryId) => onSelectView({ feedId: null, categoryId, starred: false, status: 'all' })}
      />
      <SubscribeDialog
        isOpen={modals.addFeedOpen}
        onClose={modals.closeAddFeed}
        categories={categories}
        initialTab={modals.addFeedInitialTab}
        initialCategory={modals.addFeedInitialCategory}
        initialUrl={modals.addFeedInitialUrl}
        onOpenMedia={handleOpenMedia}
        scope={scopeFor(mediaType)}
      />
      <ShareLinkDialog onFollow={(url) => openAddFeed(undefined, 'link', url)} />
      <ShortcutSheet open={modals.shortcutsOpen} onClose={modals.closeShortcuts} />
    </>
  );
}
