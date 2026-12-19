/**
 * @file PhoneShell.tsx
 * @description The phone layout: the header row with the large title, the screen for the current tab (a story list, the Feeds index, Listen, Watch or Books), the floating tab bar, the ⋮ view sheet and the full-screen reader.
 * The reader overlay hides the tab bar and sets `html[data-phone-reader="open"]` so the now-playing capsule (PhoneCapsule) can hide itself there. `--phone-bottom-chrome` is how far a list must pad to clear the tab bar (and the capsule when one shows; `--phone-mini-h` on the root tells it).
 * Listen, Watch and Today own their screens: they name the title, subtitle, back button and tools through `usePhoneHeader` (phoneStore's `header`), and the shell draws them in this one header.
 * Settings is a phone page like the others: `/settings` shows the list of its sections and `/settings/<section>` a section, named in the large title (its line opens the page, under its icon), with Back to Settings in place of the mark. No tab is current there; a tab leaves it.
 * Used by: AppLayout (the phone branch, under 768 px).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/lib/utils';
import { ViewTransition } from '@/components/layout/ViewTransition';
import { useViewsStore } from '@/stores/views';
import { useEntriesStore } from '@/stores/entries';
import { useFeedsStore } from '@/stores/feeds';
import { isArticleFeed } from '@/lib/feed-kind';
import { markReadScope } from '@/lib/mark-view-read';
import { useListenActive } from '@/components/tts/ListenParts';
import { collapseProgress } from '@frameer/shell/largeTitle';
import { barInfo, unreadOf } from '@/components/shell/paneModel';
import type { DesktopShellActions } from '@/components/shell/DesktopShell';
import { subtitleFor } from './largeTitle';
import { PhoneHeader } from './PhoneHeader';
import { PhoneFeeds } from './PhoneScreens';
import { PhoneTabBar, type PhoneTab } from './PhoneTabBar';
import { PhoneCapsule } from '@/components/player/PhoneCapsule';
import { ViewSheet } from './ViewSheet';
import { usePhoneStore } from './phoneStore';
import { usePaper } from '@frameer/lib/paper';
import { SettingsPhoneScreen } from '@/components/settings/SettingsPage';
import { settingsSection } from '@/components/settings/settingsModel';
import { useBackToSettingsList, useSettingsRoute } from '@/components/settings/useSettingsRoute';
import '@frameer/styles/phone.css';
import './phone-chrome.css';

interface PhoneShellProps {
  list: ReactNode;
  reader?: ReactNode;
  /** null while Settings shows: no tab is current. */
  activeTab: PhoneTab | null;
  onTabChange: (tab: PhoneTab) => void;
  actions: DesktopShellActions;
  /** Tools of Books (upload). */
  headerActions?: ReactNode;
  /** A book reader is full screen: no chrome. */
  fullscreen: boolean;
}

export function PhoneShell({ list, reader, activeTab, onTabChange, actions, headerActions, fullscreen }: PhoneShellProps) {
  usePaper();
  const rootRef = useRef<HTMLDivElement>(null);
  const screen = usePhoneStore((s) => s.screen);
  const setScreen = usePhoneStore((s) => s.setScreen);
  const viewHeader = usePhoneStore((s) => s.header);
  // Settings (the `/settings` routes) is a screen of its own: the list of sections, or a section with Back to the list.
  const settings = useSettingsRoute();
  const backToSettings = useBackToSettingsList();
  const [sheetOpen, setSheetOpen] = useState(false);

  const filter = useEntriesStore(useShallow((s) => ({ feedId: s.feedId, categoryId: s.categoryId, starred: s.starred, status: s.status, mediaType: s.mediaType, viewId: s.viewId })));
  const viewName = useViewsStore((s) => s.views.find((v) => v.id === filter.viewId)?.name);
  const viewUnread = useViewsStore((s) => (filter.viewId ? s.counts[filter.viewId] ?? null : null));
  const feeds = useFeedsStore((s) => s.feeds);
  const articleCount = useMemo(() => feeds.filter(isArticleFeed).length, [feeds]);
  const categories = useFeedsStore((s) => s.categories);
  const counters = useFeedsStore((s) => s.counters);
  // The capsule shows while something plays: lists pad for it.
  const ttsActive = useListenActive();
  const readerOpen = Boolean(reader) && !settings.open;

  // What the reader overlay tells the rest of the page.
  useEffect(() => {
    if (!readerOpen) return;
    const stage = rootRef.current;
    document.documentElement.dataset.phoneReader = 'open';
    return () => {
      delete document.documentElement.dataset.phoneReader;
      // The title did not follow the list while the story covered it: bring it back in step.
      const list = stage?.querySelector<HTMLElement>('.content-below-header, [data-phone-scroll]');
      if (stage && list && stage.dataset.largeTitle !== undefined) stage.style.setProperty('--title-p', String(collapseProgress(list.scrollTop)));
    };
  }, [readerOpen]);

  // A section view that owns its screen (Listen, Watch) names it itself.
  const ownHeader = screen === null && !settings.open && (filter.mediaType === 'listen' || filter.mediaType === 'watch' || filter.mediaType === 'today') ? viewHeader : null;

  // The title, subtitle and back target of the current screen.
  const head = useMemo(() => {
    if (settings.open) {
      // The page's line sits in its frame, beside its icon, so the header carries the name alone.
      return { title: settings.section ? settingsSection(settings.section).label : 'Settings', subtitle: undefined, drill: false };
    }
    if (screen === 'feeds') return { title: 'Feeds', subtitle: `${articleCount} ${articleCount === 1 ? 'feed' : 'feeds'}`, drill: false };
    if (ownHeader) return { title: ownHeader.title ?? barInfo(filter, feeds, categories, undefined, viewName).title, subtitle: ownHeader.subtitle, drill: false };
    const info = barInfo(filter, feeds, categories, undefined, viewName);
    const unread = filter.viewId ? viewUnread : unreadOf(filter, counters, feeds);
    const reading = filter.mediaType !== 'books' && filter.mediaType !== 'listen' && filter.mediaType !== 'watch';
    return {
      title: filter.mediaType === 'readlater' ? 'Read later' : info.title,
      subtitle: reading ? (filter.mediaType === 'readlater' ? undefined : subtitleFor(unread)) : filter.mediaType === 'books' ? viewHeader?.subtitle : undefined,
      drill: activeTab === 'feeds',
    };
  }, [settings.open, settings.section, screen, feeds, articleCount, categories, counters, filter, activeTab, ownHeader, viewName, viewUnread, viewHeader?.subtitle]);

  const listing = !settings.open && screen === null && (activeTab === 'today' || activeTab === 'feeds');

  const screenKey = `${settings.open ? `settings/${settings.section ?? ''}` : activeTab}:${screen ?? ''}:${head.title}`;

  const scrollToTop = useCallback(() => {
    const scroller = rootRef.current?.querySelector<HTMLElement>('.content-below-header, [data-phone-scroll]');
    scroller?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Mark all read is for article lists only (lib/mark-view-read), as ⇧A on the desktop: not Today's edition.
  const canMarkRead = markReadScope(filter) !== null;
  const markAllRead = useCallback(() => {
    const scope = markReadScope(useEntriesStore.getState());
    const feedsStore = useFeedsStore.getState();
    if (scope?.kind === 'feed') void feedsStore.markFeedAsRead(scope.feedId);
    else if (scope?.kind === 'folder') void feedsStore.markCategoryAsRead(scope.categoryId);
    else if (scope) void useEntriesStore.getState().markAllAsRead();
  }, []);

  const sectionTools = settings.open ? undefined : ownHeader ? ownHeader.actions : filter.mediaType === 'books' ? headerActions : undefined;

  const body =
    settings.open ? (
      <SettingsPhoneScreen section={settings.section} />
    ) : screen === 'feeds' ? (
      <PhoneFeeds actions={actions} />
    ) : (
      list
    );

  const style = {
    '--phone-mini-h': ttsActive && !readerOpen ? '64px' : '0px',
    '--lh-lt-h': head.subtitle ? '76px' : '46px',
  } as CSSProperties;

  return (
    <div ref={rootRef} className={cn('lh-phone', 'lh-paper', 'h-[100lvh] min-h-[100lvh] w-screen flex flex-col overflow-hidden')} style={style} data-reader={readerOpen ? 'open' : undefined}>
      {!fullscreen && (
        <PhoneHeader
          title={head.title}
          subtitle={head.subtitle}
          onBack={settings.open ? (settings.section ? backToSettings : undefined) : ownHeader?.onBack ?? (head.drill ? () => setScreen('feeds') : undefined)}
          backLabel={settings.open ? 'Back to Settings' : ownHeader?.onBack ? (ownHeader.backLabel ?? 'Back') : 'Back to Feeds'}
          compact={ownHeader?.compact}
          scrollKey={screenKey}
          onSearch={actions.onOpenSearch}
          onMore={() => setSheetOpen(true)}
          actions={sectionTools}
        />
      )}

      <div className="flex-1 min-h-0 relative lh-phone-stage">
        <div className="h-full overflow-y-auto bg-[var(--canvas)] lh-phone-scroll">
          <ViewTransition transitionKey={screenKey}>{body}</ViewTransition>
        </div>

        {/* The story, full screen over everything. */}
        {readerOpen && <div data-phone-reader className={cn('fixed inset-0 z-40 bg-[var(--color-surface-primary)]', 'lh-fade-in')}>{reader}</div>}
      </div>

      {/* The capsule slot: above the tab bar, empty while nothing plays. */}
      {!readerOpen && !fullscreen && (
        <div data-capsule-slot>
          <PhoneCapsule />
        </div>
      )}

      {!readerOpen && !fullscreen && <PhoneTabBar activeTab={activeTab} onTabChange={onTabChange} onScrollToTop={scrollToTop} />}

      <ViewSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        listing={listing}
        onMarkAllRead={canMarkRead ? markAllRead : undefined}
        onFollowSite={listing || screen === 'feeds' ? () => actions.onAddFeed(undefined, 'rss') : undefined}
        onOpenSettings={actions.onOpenSettings}
        onSelectView={actions.onSelectView}
      />
    </div>
  );
}
