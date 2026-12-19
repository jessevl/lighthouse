/**
 * @file _app.tsx
 * @description The app behind sign-in: a layout route without a path that keeps one shell mounted for `/` (the views) and `/settings/...` (Settings in the pane and stage), so going to Settings and back never remounts a list, the player or a reader. Which view shows is the entries store's filter (useViewNavigation); whether Settings shows is the URL (useSettingsRoute). Picking a view anywhere (the rail, a tab, search) leaves Settings.
 * It wires the stores to the shell: the reading order j and k walk, the keyboard shortcuts, the phone tabs, the launch parameters and the modals (ShellModals).
 */
/* eslint-disable react-refresh/only-export-components -- a route module exports Route next to its page component, as TanStack Router requires */
import { createFileRoute, Outlet, useRouter } from '@tanstack/react-router';
import { useEffect, useCallback, useMemo } from 'react';
import { useFeedsStore } from '@/stores/feeds';
import { isArticleFeed } from '@/lib/feed-kind';
import { hasLaunchParams, parseLaunch } from '@/lib/launch-params';
import { LazyBooksView, LazyListenView, LazyWatchView } from '@/components/shell/LazySections';
import { usePreloadSections } from '@/hooks/usePreloadSections';
import { useEntriesStore } from '@/stores/entries';
import { useSettingsStore } from '@/stores/settings';
import { useReaderBarStore } from '@/stores/readerBar';
import { useEditionStore } from '@/stores/edition';
import { pageOfStory } from '@/lib/edition/binder';
import { AppLayout, type NavTab } from '@/components/layout/AppLayout';
import { EntryList } from '@/components/entries/EntryList';
import { ArticleReader } from '@/components/entries/ArticleReader';
import { ShellModals } from '@/components/shell/ShellModals';
import type { DesktopShellActions } from '@/components/shell/DesktopShell';
import { BookHeaderActions } from '@/components/books/BooksBar';
import { FeedsView } from '@/components/feeds/FeedsView';
import { FeedsBarActions } from '@/components/feeds/FeedsBar';
import { ReadLaterBarActions } from '@/components/shell/ReadLaterBar';
import { EditionView } from '@/components/edition/EditionView';
import { SECTION_SELECTION, selectionForRow } from '@/components/shell/paneModel';
import { useResolvedArrange, useResolvedView } from '@/lib/view-scope';
import { arrangeStories } from '@/lib/arrange';
import { useFrontLead } from '@/stores/frontLead';
import { READ_LATER_CHANGED, toggleReadLater } from '@/lib/read-later';
import { cardToEntry } from '@/lib/edition/card';
import { firstStoryOn, storyOrder } from '@/lib/edition/binder';
import { openFeedPanel } from '@/components/feeds/FeedPanel';
import { LineIcon } from '@/icons/LineIcon';
import { useModulesStore } from '@/stores/modules';
import { ListenEngine } from '@/components/tts/ListenEngine';
import { useAiStore } from '@/stores/ai';
import { OPEN_STORY } from '@/lib/also-fold';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useShellModals } from '@/hooks/useShellModals';
import { useViewNavigation } from '@/hooks/useViewNavigation';
import { useRefresh } from '@/hooks/useRefresh';
import { usePhoneStore } from '@/components/shell/mobile/phoneStore';
import type { ViewSelection } from '@/hooks/useViewNavigation';
import type { Entry } from '@/types/api';
import { api } from '@/api/client';
import { saveLinkForLater } from '@/lib/save-link';
import { useSharedLinkStore } from '@/stores/sharedLink';
import { canToggleUnread, markAround, toggleUnreadOnly } from '@/lib/triage';
import { useListOrderStore } from '@/stores/listOrder';
import { FeedFront } from '@/components/feeds/FeedFront';
import { settingsLocation } from '@/components/settings/settingsModel';
import { useOpenSettings, useSettingsRoute } from '@/components/settings/useSettingsRoute';

function HomePage() {
  usePreloadSections();
  const { feeds, categories, fetchFeeds, fetchCategories, fetchCounters, isLoading: feedsLoading } = useFeedsStore();
  const {
    entries,
    selectedEntry,
    isLoading,
    isRefetching,
    status,
    feedId,
    categoryId,
    mediaType,
    fetchEntries,
    fetchMoreEntries,
    hasMore,
    isLoadingMore,
    selectEntry,
    markAsRead,
    markAsUnread,
    getFilteredEntries,
  } = useEntriesStore();

  const articleFeeds = useMemo(() => feeds.filter(isArticleFeed), [feeds]);
  const einkMode = useSettingsStore((s) => s.einkMode);
  const modals = useShellModals();
  const router = useRouter();
  const settings = useSettingsRoute();
  const openSettings = useOpenSettings();
  // Settings is a route over the views: picking a view from it goes back to `/`. Reads the router at call time, so callbacks made before a navigation still see where it went. True when it left.
  const leaveSettings = useCallback((): boolean => {
    if (!settingsLocation(router.state.location.pathname).open) return false;
    void router.navigate({ to: '/' });
    return true;
  }, [router]);
  const { refresh: handleRefresh } = useRefresh();
  const {
    viewScopeKey,
    handleSelectView,
  } = useViewNavigation();

  // Settings for view mode
  const {
    showArticleImages,
  } = useSettingsStore();
  const { layout: viewMode, open: openMode } = useResolvedView(viewScopeKey);
  // Today is the edition (stores/edition.ts): its stories come from the binding, not from the entries list.
  const isToday = mediaType === 'today';
  const editionPages = useEditionStore((s) => s.pages);
  const editionBinding = useEditionStore((s) => s.binding);

  // Load initial data
  useEffect(() => {
    fetchFeeds();
    fetchCategories();
    fetchCounters();
    fetchEntries();
    useModulesStore.getState().fetchModules();
    void useAiStore.getState().load(true);
  }, [fetchFeeds, fetchCategories, fetchCounters, fetchEntries]);

  // The Read later view follows what is kept: keeping or dropping a story changes its list.
  useEffect(() => {
    if (mediaType !== 'readlater') return;
    const reload = () => void fetchEntries();
    window.addEventListener(READ_LATER_CHANGED, reload);
    return () => window.removeEventListener(READ_LATER_CHANGED, reload);
  }, [mediaType, fetchEntries]);

  const handleSelectEntry = useCallback((entry: Entry | null) => {
    selectEntry(entry);
    // Opening a story marks it read. The list re-renders for that, so it waits for its own task: the story's first render
    // (the reader mounting) and the list's repaint together were one 50 to 90 ms task on a phone.
    if (entry && entry.status === 'unread') {
      window.setTimeout(() => markAsRead(entry.id), 0);
    }
  }, [selectEntry, markAsRead]);

  // A feed front page row opens its story: from the list when it is there, else fetched.
  const openStoryById = useCallback((id: string) => {
    const inList = entries.find((e) => e.id === id);
    if (inList) handleSelectEntry(inList);
    else api.getEntry(id).then(handleSelectEntry).catch(() => undefined);
  }, [entries, handleSelectEntry]);

  // A source in "Also in" or a cited story opens its story wherever it is asked (lib/also-fold).
  useEffect(() => {
    const open = (event: Event) => openStoryById((event as CustomEvent<string>).detail);
    window.addEventListener(OPEN_STORY, open);
    return () => window.removeEventListener(OPEN_STORY, open);
  }, [openStoryById]);

  // Get current view title
  const getViewTitle = useCallback(() => {
    if (mediaType === 'today') return 'Today';
    if (mediaType === 'books') return 'Books';
    if (mediaType === 'listen') return 'Listen';
    if (mediaType === 'watch') return 'Watch';
    if (mediaType === 'feeds') return 'Feeds';
    if (mediaType === 'readlater') return 'Read later';
    if (feedId) {
      const feed = feeds.find(f => f.id === feedId);
      return feed?.title || 'Feed';
    }
    if (categoryId) {
      const category = categories.find(c => c.id === categoryId);
      return category?.title || 'Category';
    }
    return 'All feeds';
  }, [mediaType, feedId, categoryId, feeds, categories]);

  // Which empty state the list shows when it has nothing: decided by the view, not by its title
  const emptyVariant: 'today' | 'readLater' | 'feed' | 'follow' = mediaType === 'readlater'
    ? 'readLater'
    : feedId || categoryId
      ? 'feed'
      : articleFeeds.length === 0 && !feedsLoading
        ? 'follow'
        : 'today';

  // Get filtered entries based on media type
  // eslint-disable-next-line react-hooks/exhaustive-deps -- getFilteredEntries reads the store; `entries` and `mediaType` are what make it return something new
  const filteredEntries = useMemo(() => getFilteredEntries(), [entries, mediaType, getFilteredEntries]);

  // A Feeds list is walked as it is arranged (lib/arrange): a front page's lead first, as the list published it (stores/frontLead), then the time groups.
  const arrange = useResolvedArrange(viewScopeKey);
  const frontLeadIds = useFrontLead(viewScopeKey);
  const readingOrder = useMemo(() => arrangeStories(filteredEntries, arrange, frontLeadIds).order, [filteredEntries, arrange, frontLeadIds]);

  // The triage keys and the bar's menu read the order the list is walked in.
  useEffect(() => {
    useListOrderStore.getState().set(readingOrder.map((e) => e.id));
  }, [readingOrder]);

  // Today walks the edition's own order: j and k follow the pages, not the entries list.
  const todayOrder = useMemo(() => storyOrder(editionPages), [editionPages]);

  // Find current entry index for navigation
  const currentIndex = useMemo(() => {
    if (!selectedEntry) return -1;
    return isToday ? todayOrder.indexOf(selectedEntry.id) : readingOrder.findIndex(e => e.id === selectedEntry.id);
  }, [selectedEntry, readingOrder, isToday, todayOrder]);
  const listLength = isToday ? todayOrder.length : readingOrder.length;

  // Navigation handlers
  // Previous and Next keep a lifted story lifted.
  const moveTo = useCallback((entry: Entry) => {
    handleSelectEntry(entry);
    const bar = useReaderBarStore.getState();
    if (bar.liftedEntryId !== null) bar.lift(entry.id);
  }, [handleSelectEntry]);

  // A story chosen on Today: the store's fallback chain finds it, then it opens like any story and the page follows it.
  const openFromToday = useCallback(async (id: string, keepLift = false) => {
    try {
      const entry = await useEditionStore.getState().open(id);
      const edition = useEditionStore.getState();
      const at = edition.pageOf(id);
      if (at >= 0) edition.goTo(at);
      if (keepLift) moveTo(entry);
      else handleSelectEntry(entry);
    } catch {
      /* the story is gone from the edition and from the server */
    }
  }, [moveTo, handleSelectEntry]);

  const goToPreviousEntry = useCallback(() => {
    if (currentIndex <= 0) return;
    if (isToday) void openFromToday(todayOrder[currentIndex - 1], true);
    else moveTo(readingOrder[currentIndex - 1]);
  }, [currentIndex, readingOrder, moveTo, isToday, todayOrder, openFromToday]);

  const goToNextEntry = useCallback(() => {
    if (isToday) {
      // Nothing open yet: j starts with the first story on the page.
      if (currentIndex < 0) {
        const edition = useEditionStore.getState();
        const first = edition.pages[edition.page] ? firstStoryOn(edition.pages[edition.page]) : null;
        if (first !== null) void openFromToday(first);
      } else if (currentIndex < todayOrder.length - 1) void openFromToday(todayOrder[currentIndex + 1], true);
      return;
    }
    if (currentIndex < readingOrder.length - 1) {
      moveTo(readingOrder[currentIndex + 1]);
    }
  }, [currentIndex, readingOrder, moveTo, isToday, todayOrder, openFromToday]);

  // Enter or o on Today: the story that has focus (a tile), else the first story on the page.
  const openFocusedToday = useCallback(() => {
    const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-story-id]');
    const id = focused ? (focused.dataset.storyId ?? null) : null;
    const edition = useEditionStore.getState();
    const first = edition.pages[edition.page] ? firstStoryOn(edition.pages[edition.page]) : null;
    const target = id !== null && id !== '' ? id : first;
    if (target !== null) void openFromToday(target);
  }, [openFromToday]);

  // The card after the last page, and Next: the next story in Today's order, as an entry made from its card.
  const nextTodayEntry = useMemo(() => {
    if (!isToday || currentIndex < 0) return undefined;
    const card = editionBinding?.cards[todayOrder[currentIndex + 1]];
    return card ? cardToEntry(card) : undefined;
  }, [isToday, currentIndex, editionBinding, todayOrder]);

  // The section of the story open from Today ("Top stories"), for the full view's crumb: the section of the page that holds it, else the one that lists it (the cover's lead has no section of its own).
  const todaySection = useMemo(() => {
    if (!isToday || !selectedEntry || !editionBinding) return undefined;
    const page = editionPages[pageOfStory(editionPages, selectedEntry.id)];
    const id = page?.sectionId ?? editionBinding.sections.find((s) => s.storyIds.includes(selectedEntry.id))?.id;
    return editionBinding.sections.find((s) => s.id === id)?.title;
  }, [isToday, selectedEntry, editionPages, editionBinding]);

  // Keyboard shortcuts. On a Settings page the list and story keys stand down (the list is not on screen), so arrows scroll and Enter presses buttons there.
  const onViews = !settings.open;
  useKeyboardShortcuts({
    onNextEntry: onViews ? goToNextEntry : undefined,
    onPreviousEntry: onViews ? goToPreviousEntry : undefined,
    onOpenEntry: onViews ? () => {
      if (selectedEntry) return;
      if (isToday) openFocusedToday();
      else if (readingOrder.length > 0) handleSelectEntry(readingOrder[0]);
    } : undefined,
    // The one Escape. Menus, cards and sheets and the selection take theirs first; then a lifted story goes back to the pane; then the story closes.
    onCloseEntry: onViews ? () => {
      const bar = useReaderBarStore.getState();
      if (bar.liftedEntryId !== null) bar.drop();
      else selectEntry(null);
    } : undefined,
    onToggleRead: onViews ? () => {
      if (selectedEntry) {
        if (selectedEntry.status === 'unread') {
          markAsRead(selectedEntry.id);
        } else {
          markAsUnread(selectedEntry.id);
        }
      }
    } : undefined,
    // S and D keep a story for later; Read later is the server bookmark.
    onToggleReadLater: onViews ? () => {
      if (selectedEntry) void toggleReadLater(selectedEntry);
    } : undefined,
    onOpenInBrowser: onViews ? () => {
      if (selectedEntry) {
        window.open(selectedEntry.url, '_blank');
      }
    } : undefined,
    // Triage on the open story: everything above or below it read, and the unread-only switch of an article list.
    onMarkAboveRead: onViews && !isToday ? () => markAround('above') : undefined,
    onMarkBelowRead: onViews && !isToday ? () => markAround('below') : undefined,
    onToggleUnreadOnly: onViews && canToggleUnread(mediaType) ? toggleUnreadOnly : undefined,
    onRefresh: handleRefresh,
    onOpenSearch: modals.openSearch,
    onOpenSettings: () => openSettings(),
    // `?` opens the shortcut sheet; while it is up it takes the keys itself (ShortcutSheet).
    onShowHelp: modals.toggleShortcuts,
    enabled: !modals.searchOpen && !modals.shortcutsOpen,
  });

  // The phone tab bar: Today, Feeds, Listen, Watch, Books. Feeds can be a phone screen of its own (phoneStore) or a view of the
  // entries store: Today is the edition, Feeds is every Reading view, Read later included (it is a row of the Feeds screen).
  const phoneScreen = usePhoneStore((s) => s.screen);
  // Settings is no tab: none is current while it shows.
  const activeTab: NavTab | null = useMemo(() => {
    if (settings.open) return null;
    if (phoneScreen === 'feeds') return 'feeds';
    if (mediaType === 'listen') return 'listen';
    if (mediaType === 'watch') return 'watch';
    if (mediaType === 'books') return 'books';
    if (mediaType === 'today') return 'today';
    return 'feeds';
  }, [settings.open, phoneScreen, mediaType]);

  // Any view picked from the shell (search, the Feeds screen, a story's feed, the rail) leaves the phone-only screens and Settings.
  // From Settings the view is not added to the view history: Back goes back through the router, to Settings.
  const selectView = useCallback((view: ViewSelection) => {
    usePhoneStore.getState().setScreen(null);
    const left = leaveSettings();
    handleSelectView(view, !left);
  }, [handleSelectView, leaveSettings]);

  // A story picked in the search palette: it opens over the views, so Settings gives way.
  const selectEntryFromSearch = useCallback((entry: Entry) => {
    leaveSettings();
    handleSelectEntry(entry);
  }, [leaveSettings, handleSelectEntry]);

  // Handle mobile navigation tab changes
  const handleTabChange = useCallback((tab: NavTab) => {
    switch (tab) {
      case 'today':
        selectView(SECTION_SELECTION.today);
        break;
      case 'feeds':
        leaveSettings();
        usePhoneStore.getState().setScreen('feeds');
        break;
      case 'listen':
        selectView(SECTION_SELECTION.listen);
        break;
      case 'watch':
        selectView(SECTION_SELECTION.watch);
        break;
      case 'books':
        selectView({ feedId: null, categoryId: null, starred: false, status: 'all', mediaType: 'books' });
        break;
    }
  }, [selectView, leaveSettings]);

  // Watch is not offered in e-ink: leaving a Watch view when e-ink turns on. Turning e-ink on in Settings keeps Settings on screen; the view under it changes.
  useEffect(() => {
    if (!einkMode || mediaType !== 'watch') return;
    usePhoneStore.getState().setScreen(null);
    handleSelectView(SECTION_SELECTION.listen);
  }, [einkMode, mediaType, handleSelectView]);

  // Opened from a home-screen shortcut (?section=) or with a link shared to the app (?url=, ?text=): act on it once,
  // then take the query off the address so a reload does not repeat it (lib/launch-params, public/manifest.json).
  useEffect(() => {
    const search = window.location.search;
    if (!hasLaunchParams(search)) return;
    const launch = parseLaunch(search);
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.hash);
    if (launch.section) handleTabChange(launch.section);
    // A shared link asks first (Read later, Follow); the bookmarklet's address is saved at once.
    if (launch.sharedUrl) useSharedLinkStore.getState().open(launch.sharedUrl);
    if (launch.saveUrl) void saveLinkForLater(launch.saveUrl);
    // once, on the first render
    // eslint-disable-next-line react-hooks/exhaustive-deps -- launch parameters are applied once, on the first render
  }, []);

  // The desktop shell's wiring: rail, pane and bar call these
  const { openSearch, openAddFeed } = modals;
  const desktopActions = useMemo<DesktopShellActions>(() => ({
    onSelectView: (view) => selectView(view),
    onOpenSearch: openSearch,
    onOpenSettings: () => openSettings(),
    onAddFeed: (categoryId, tab) => openAddFeed(categoryId, tab ?? 'rss'),
    // Desktop edits a feed in the side panel and manages feeds as a view; the modals are the phone's.
    onEditFeed: openFeedPanel,
    onManageFeeds: () => selectView({ feedId: null, categoryId: null, starred: false, status: 'all', mediaType: 'feeds' }),
  }), [selectView, openSearch, openSettings, openAddFeed]);

  return (
    <>
      <AppLayout
        headerTitle={getViewTitle()}
        onRefresh={mediaType === 'books' ? undefined : handleRefresh}
        mediaType={mediaType === 'books' ? 'books' : 'all'}
        activeTab={activeTab}
        onTabChange={handleTabChange}
        onOpenSearch={modals.openSearch}
        desktop={{
          actions: desktopActions,
          viewScopeKey,
          barActions: mediaType === 'books' ? <BookHeaderActions /> : mediaType === 'feeds' ? <FeedsBarActions onFollow={() => modals.openAddFeed()} /> : mediaType === 'readlater' ? <ReadLaterBarActions /> : undefined,
        }}
        headerActions={
          mediaType === 'books' ? (
            <BookHeaderActions />
          ) : !feedId && !categoryId && mediaType !== 'readlater' ? (
            <div className="glass-panel-nav flex items-center px-1.5 py-1">
              <button
                onClick={() => modals.openAddFeed(undefined, 'rss')}
                className="flex items-center justify-center w-8 h-8 rounded-full text-[var(--color-text-secondary)] hover:bg-white/10 dark:hover:bg-white/10 transition-all"
                title="Add feed"
              >
                <LineIcon name="plus" className="w-[18px] h-[18px]" />
              </button>
            </div>
          ) : undefined
        }
        list={
          mediaType === 'feeds' ? (
            <FeedsView onFollow={() => modals.openAddFeed()} />
          ) : isToday ? (
            <EditionView onOpen={(id) => void openFromToday(id)} onOpenAll={() => selectView(selectionForRow('all'))} />
          ) : mediaType === 'listen' ? (
            <LazyListenView onAdd={() => modals.openAddFeed(undefined, 'link')} />
          ) : mediaType === 'watch' ? (
            <LazyWatchView onAdd={() => modals.openAddFeed(undefined, 'link')} />
          ) : mediaType === 'books' ? (
            <LazyBooksView />
          ) : (
            <EntryList
              entries={filteredEntries}
              selectedEntry={selectedEntry}
              isLoading={isLoading}
              isLoadingMore={isLoadingMore}
              isRefetching={isRefetching}
              hasMore={hasMore}
              title={getViewTitle()}
              count={filteredEntries.length}
              onSelectEntry={handleSelectEntry}
              onLoadMore={fetchMoreEntries}
              onRefresh={handleRefresh}
              onMarkAsRead={markAsRead}
              onMarkAsUnread={markAsUnread}
              viewMode={viewMode}
              arrange={arrange}
              scopeKey={viewScopeKey}
              continueRow={viewScopeKey === 'home'}
              header={feedId ? <FeedFront feedId={feedId} onOpenStory={openStoryById} /> : undefined}
              showImages={showArticleImages}
              emptyVariant={emptyVariant}
              emptyFeedTitle={feedId || categoryId ? getViewTitle() : undefined}
              onShowRead={status === 'read' ? undefined : () => selectView({ feedId: null, categoryId: null, starred: false, status: 'read' })}
              onGoToToday={() => selectView(SECTION_SELECTION.today)}
              onFollowSite={() => modals.openAddFeed(undefined, 'rss')}
              onImportOpml={() => modals.openAddFeed(undefined, 'opml')}
            />
          )
        }
        reader={selectedEntry ? (
          <ArticleReader
            entry={selectedEntry}
            onClose={() => selectEntry(null)}
            onMarkAsRead={markAsRead}
            onMarkAsUnread={markAsUnread}
            onPreviousEntry={goToPreviousEntry}
            onNextEntry={goToNextEntry}
            hasPrevious={currentIndex > 0}
            hasNext={currentIndex >= 0 && currentIndex < listLength - 1}
            // The same order j/k walk, so the card past the last page and Next agree (also in Full screen).
            nextEntry={isToday ? nextTodayEntry : currentIndex >= 0 ? readingOrder[currentIndex + 1] : undefined}
            viewName={getViewTitle()}
            todaySection={todaySection}
            // A story from Today always opens full screen.
            open={isToday ? 'full' : openMode}
            onOpenFeed={(openFeedId) => {
              selectEntry(null);
              selectView({ feedId: openFeedId, categoryId: null, starred: false, status: 'all', mediaType: 'all' });
            }}
          />
        ) : undefined}
      />

      <ShellModals
        modals={modals}
        feeds={feeds}
        categories={categories}
        onSelectEntry={selectEntryFromSearch}
        onSelectView={selectView}
        mediaType={mediaType}
      />

      {/* The one player for spoken stories: the audio element, and the phone mini (the desktop mini is in the pane foot) */}
      <ListenEngine />
      {/* The child routes (`/`, `/settings/...`) draw nothing of their own: the shell above reads the URL. */}
      <Outlet />
    </>
  );
}

export const Route = createFileRoute('/_app')({
  component: HomePage,
});
