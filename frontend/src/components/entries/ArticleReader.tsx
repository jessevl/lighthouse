/**
 * @file ArticleReader.tsx
 * @description The one article reader. lib/reader-mode decides where the story shows and how it flows: the pane (or over the list in a narrow stage) with the shell's docked bar and side panel; the full view (Full screen, any story from Today, e-ink, or lifted with F) with the docked story bar across its top (exit shown, no auto-hide; from Today it says "Back to Today" and the crumb starts at Today), faint edge arrows, the foot line under the page and the reading card; the phone with its bar, capsule, a foot line above the capsule and sheets. The scrolling pane story has the same foot line ("40 % read"). The paged reader lays itself out again once after the frame stops moving (useArticlePagination). It renders StoryBar directly and publishes the state to stores/readerBar from every surface. The e-ink lifecycle and the touch handlers are shared by all of them.
 * Used by: routes/_app (the shell's reader slot).
 */

import { useState, useCallback, useEffect, useMemo, useRef, type CSSProperties, type RefObject, useLayoutEffect } from 'react';
import { cn, stripHtml } from '@/lib/utils';
import { useIsLandscapeOrientation } from '@frameer/hooks/useMobileDetection';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { LineIcon } from '@/icons/LineIcon';
import { StoryBar } from '@/components/reader/StoryBar';
import { StoryMoreMenu } from '@/components/reader/MoreList';
import { PhoneMoreSheet, PhonePanelSheet } from '@/components/reader/StorySheets';
import type { DroppableId } from '@/lib/story-actions';
import { toggleReadLater } from '@/lib/read-later';
import type { Entry } from '@/types/api';
import { useEntriesStore } from '@/stores/entries';
import { ArticleContent } from './ArticleContent';
import { CommentsPanel } from './CommentsPanel';
import '@/components/books/epubReader.css';
import './pagedReader.css';
import { READ_WPM } from '@/lib/listen-time';
import { countWords } from '@/lib/reader-panel';
import { useArticlePagination } from './useArticlePagination';
import { api } from '@/api/client';
import { useTTSStore } from '@/stores/tts';
import { useCanSpeak } from '@/stores/ai';
import { playNow } from '@/lib/player/api';
import { rememberFullText } from '@/lib/full-text';
import { hasCommentsAvailable, isHackerNewsStub } from '@/api/comments';
import { useArticleScrollProgress } from '@/hooks/useArticleScrollProgress';
import { useSettingsStore } from '@/stores/settings';
import type { OpenStories } from '@/stores/settings';
import { readerMode } from '@/lib/reader-mode';
import { useReaderBarStore, type ReaderBarActions, type ReaderBarExtraActions, type ReaderBarSession } from '@/stores/readerBar';
import { useStageLayout } from '@/components/shell/useStageLayout';
import { nextPanel, storyPanelTitle, type OpenPanel, type PanelKind, type StoryFocus } from '@/lib/reader-panel';
import { closeSidePanelIf, openSidePanel, useShellStore, useSidePanelOpen } from '@/stores/shell';
import { ReadingPanel, READING_PANEL_ID } from '@/components/reader/ReadingPanel';
import { StoryPanel, STORY_PANEL_ID } from '@/components/reader/StoryPanel';
import { useDiscussion, SOURCE_LABEL } from './useDiscussion';
import { useStoryShortcuts } from '@/hooks/useKeyboardShortcuts';
import { ReaderNavButtons } from '@/components/reader/ReaderNavButtons';
import { ReaderFooter, NextStoryTile, type FooterTick } from '@/components/reader/ReaderFooter';
import { pageLabel } from '@/lib/section-ticks';
import { FINISHED_AT, STARTED_AT, getStoryProgress, markStoryFinished, saveStoryProgress, type RemoteProgress } from '@/lib/story-progress';
import { blockPosition, firstVisibleBlock, useHandoffOffer } from '@/lib/handoff';
import { SyncPositionToast } from '@/components/reader/SyncPositionToast';
import { useReaderKeyboard } from '@/components/reader';
import { useAutoHideControls } from '@/components/reader/useAutoHideControls';
import { usePaginationWheel } from '@/components/reader/usePaginationWheel';
import { useResolvedIsDark } from '@/hooks/useResolvedIsDark';
import { getReaderSurfaceVars, resolveReaderTheme } from '@/lib/reader-surface';
import { getEpubReaderTheme } from '@/lib/epub-reader-themes';
import { getTapZoneAction } from '@/components/reader/tap-zones';
import {
  SWIPE_AXIS_LOCK_PX,
  SWIPE_COMMIT_DISTANCE_PX,
  isHorizontalSwipe,
  shouldCommitSwipe,
} from '@/components/reader/swipe-follow';

const PAGINATION_TAP_MAX_DISTANCE_PX = 10;
const PAGINATION_TAP_MAX_DURATION_MS = 250;
const SYNTHETIC_CLICK_SUPPRESS_MS = 350;
const LEFT_EDGE_DISMISS_WIDTH_PX = 30;

/** Space and Enter on a chrome button press the button: the reader's keyboard hook would turn them into page turns. */
const pressKeysStayHere = (event: React.KeyboardEvent) => {
  if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
};

/** Every bar action as a row of the right-click menu: there is no folded set to complement. */
const CONTEXT_MENU_ACTIONS: DroppableId[] = ['listen', 'readerview', 'discussion', 'readlater', 'share'];

interface PagedCardProps {
  kind: PanelKind;
  entry: Entry;
  content: string;
  readerLoaded: boolean;
  focus: StoryFocus | null;
  focusNonce: number;
  onClose: () => void;
}

/** The reading settings, or the story panel, as a card over the full view, closed by its X, Escape or a press outside. */
function PagedReadingCard({ kind, entry, content, readerLoaded, focus, focusNonce, onClose }: PagedCardProps) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <>
      <div className="pr-scrim" data-testid="paged-scrim" onClick={onClose} />
      <div className="pr-card" role="dialog" aria-label={kind === 'settings' ? 'Reading settings' : storyPanelTitle(focus)} data-testid="side-panel" onKeyDown={pressKeysStayHere}>
        {kind === 'settings' ? (
          <ReadingPanel onClose={onClose} />
        ) : (
          <StoryPanel entry={entry} content={content} readerLoaded={readerLoaded} focus={focus} focusNonce={focusNonce} onClose={onClose} />
        )}
      </div>
    </>
  );
}

/** How close to a side the pointer must come before that side's arrow shows in full. */
const EDGE_REACH_PX = 140;

interface ArticleReaderProps {
  entry: Entry;
  onClose: () => void;
  onMarkAsRead: (entryId: string) => void;
  onMarkAsUnread: (entryId: string) => void;
  onPreviousEntry?: () => void;
  onNextEntry?: () => void;
  hasPrevious?: boolean;
  hasNext?: boolean;
  /** Open stories of the view the story was opened from; it decides where the story shows and how it flows (lib/reader-mode). Absent: Beside. */
  open?: OpenStories;
  /** The story after this one, in the order Next walks (j/k); the card past the last page offers it. */
  nextEntry?: Entry;
  /** What the current list is called ("Technology"), for the card past the last page. */
  viewName?: string;
  /** Opens a feed's list (the actions sheet's feed row on the phone). */
  /** The Today section the story was opened from ("Top stories"); the full view's crumb reads "Today › section › feed". Only with `viewName` "Today". */
  todaySection?: string;
  onOpenFeed?: (feedId: string) => void;
}

/** The bar's callbacks: each reaches whatever handler the reader holds when it is pressed, so the object stays stable. */
function latestBarActions(
  handlers: { current: ReaderBarActions & ReaderBarExtraActions },
): ReaderBarActions & ReaderBarExtraActions {
  const call = <K extends keyof ReaderBarActions>(key: K) => (...args: Parameters<ReaderBarActions[K]>) =>
    (handlers.current[key] as (...a: Parameters<ReaderBarActions[K]>) => void)(...args);
  return {
    previous: call('previous'),
    next: call('next'),
    listen: call('listen'),
    toggleReaderView: call('toggleReaderView'),
    refreshReaderView: call('refreshReaderView'),
    toggleDiscussion: call('toggleDiscussion'),
    toggleStoryPanel: call('toggleStoryPanel'),
    togglePanel: call('togglePanel'),
    toggleReadLater: call('toggleReadLater'),
    toggleRead: call('toggleRead'),
    share: call('share'),
    openOriginal: call('openOriginal'),
    close: call('close'),
    fullView: () => handlers.current.fullView?.(),
  };
}

export function ArticleReader({
  entry,
  onClose,
  onMarkAsRead,
  onMarkAsUnread,
  onPreviousEntry,
  onNextEntry,
  hasPrevious = false,
  hasNext = false,
  open,
  nextEntry,
  viewName = 'Home',
  onOpenFeed,
  todaySection,
}: ArticleReaderProps) {
  const isUnread = entry.status === 'unread';
  // A story opened from Today: the bar's exit says where it goes back to.
  const fromToday = viewName === 'Today';
  const isMobile = useIsMobile();
  const isLandscape = useIsLandscapeOrientation();
  const einkMode = useSettingsStore((s) => s.einkMode);
  const articleTypography = useSettingsStore((s) => s.articleTypography);
  const readerToolbarHideDelay = useSettingsStore((s) => s.readerToolbarHideDelay);
  const articleLightTheme = useSettingsStore((s) => s.articleLightTheme);
  const articleDarkTheme = useSettingsStore((s) => s.articleDarkTheme);
  const stageLayout = useStageLayout();
  const liftedEntryId = useReaderBarStore((s) => s.liftedEntryId);
  const lift = useReaderBarStore((s) => s.lift);
  const drop = useReaderBarStore((s) => s.drop);
  const lifted = liftedEntryId !== null;
  const mode = readerMode({
    open: open ?? 'beside',
    phoneShell: isMobile,
    narrowStage: stageLayout === 'narrow',
    eink: einkMode,
    lifted,
  });
  const isPaginated = mode.flow === 'pages';
  // The phone and the full view fill their slot (fixed inset-0: the screen on the phone, the stage card on the desktop, whose full-view slot contains it); the pane and the over-list column live in the shell.
  const isOverlayReaderLayout = mode.surface === 'phone' || mode.surface === 'full';
  // The phone: the pill header and the capsule of actions, with sheets.
  const phoneChrome = mode.surface === 'phone';
  // The story column of the desktop shell: the docked bar and the reading panel carry the tools.
  const isDocked = mode.surface === 'pane' || mode.surface === 'over-list';
  // The full view: the docked story bar across the top, the foot line and the reading card.
  const desktopOverlay = mode.surface === 'full';
  // Where the reading card shows: floating over the full view, or as a sheet on the phone.
  const cardSurface = desktopOverlay || phoneChrome;
  const isDarkMode = useResolvedIsDark();
  // Page colour works like the book reader's: one scheme remembered per app
  // mode, so the reader keeps following the app theme automatically.
  const readerTheme = resolveReaderTheme({
    einkMode,
    appIsDark: isDarkMode,
    lightTheme: articleLightTheme,
    darkTheme: articleDarkTheme,
  });
  const isReaderDark = getEpubReaderTheme(readerTheme).isDark;
  const readerSurfaceVars = getReaderSurfaceVars(readerTheme);
  
  // Per-feed content fetch policy
  const feedPolicy = entry.feed?.content_fetch_policy || 'rss_only';
  
  // Reader view state
  const [isReaderView, setIsReaderView] = useState(false);
  const [readerContent, setReaderContent] = useState<string | null>(null);
  const [isLoadingReader, setIsLoadingReader] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  // The reading card of the full view, or the phone's sheet (the docked layout uses the shell's side panel instead).
  const [cardKind, setCardKind] = useState<PanelKind | null>(null);
  const cardOpen = cardKind !== null;
  // The phone's reading settings sheet is up: the controls stay.
  const showTypography = phoneChrome && cardKind === 'settings';
  // Right-click inside the story: the More list at the pointer.
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  // The phone's actions sheet.
  const [moreOpen, setMoreOpen] = useState(false);

  // Auto-hide the prev/next entry navigation buttons after inactivity
  // (useAutoHideControls call is below, after showComments is declared)
  const [showNavButtons, setShowNavButtons] = useState(() => !useSettingsStore.getState().einkMode);

  // Comments panel state - auto-open on desktop only (mobile requires manual open)
  const hasComments = hasCommentsAvailable(entry);
  // The phone's discussion overlay; the other surfaces show the discussion in the story panel.
  const [showComments, setShowComments] = useState(false);

  // Auto-hide the prev/next entry navigation buttons after inactivity.
  // Suppressed while panels are open so buttons don't vanish mid-interaction.
  useAutoHideControls(showNavButtons, setShowNavButtons, !isPaginated || showTypography || showComments || cardOpen, readerToolbarHideDelay * 1000);

  // These reset when the story or the layout changes: adjusted during render rather than in effects, so no frame shows the old state.
  const navKey = `${entry.id}|${isPaginated}`;
  const [seenNavKey, setSeenNavKey] = useState(navKey);
  if (seenNavKey !== navKey) {
    setSeenNavKey(navKey);
    setShowNavButtons(!(useSettingsStore.getState().einkMode && isPaginated));
  }

  // Update showComments when entry changes (keep closed on mobile)
  const storyKey = `${entry.id}|${phoneChrome}`;
  const [seenStoryKey, setSeenStoryKey] = useState(storyKey);
  if (seenStoryKey !== storyKey) {
    setSeenStoryKey(storyKey);
    setShowComments(false);
    setContextMenu(null);
    setMoreOpen(false);
    // A sheet belongs to the story it was opened on; the full view's card stays through Previous and Next.
    if (phoneChrome) setCardKind(null);
  }
  
  // Reset reader view when entry changes
  const [prevEntryId, setPrevEntryId] = useState(entry.id);
  if (entry.id !== prevEntryId) {
    setPrevEntryId(entry.id);
    setIsReaderView(false);
    setReaderContent(null);
    setIsLoadingReader(false);
  }
  
  // Auto-fetch based on per-feed content_fetch_policy:
  //  - 'always': content was pre-fetched during sync, already full in entry.content → no fetch needed
  //  - 'on_demand': fetch full article when the user opens it
  //  - 'rss_only': show RSS content as-is, manual toggle still available
  // Fallback: if content is too short (< 100 chars) and policy isn't rss_only, fetch anyway
  //
  // Never crawl non-RSS sources or media entries (YouTube, podcasts, videos).
  const feedSourceType = entry.feed?.source_type || 'rss';
  const isYouTube = /youtube\.com|youtu\.be/.test(entry.url);
  const isAudio = !!entry.enclosures?.some(e => e.mime_type?.startsWith('audio/'));
  const isVideo = !!entry.enclosures?.some(e => e.mime_type?.startsWith('video/'));
  const canUseReaderView = feedSourceType === 'rss' && !isYouTube && !isAudio && !isVideo;
  // The story the automatic fetch ran (or runs) for. A ref, not state: the effect must not re-run, and so cancel its
  // own request, because it set it.
  const autoFetchedFor = useRef<string | null>(null);
  const isContentTooShort = stripHtml(entry.content || '').trim().length < 100;
  // A Hacker News story carries only HN's link lines: its article is always fetched (the server finds it behind the HN page).
  const hackerNewsStub = isHackerNewsStub(entry, stripHtml(entry.content || ''));
  const shouldAutoFetch = canUseReaderView && (feedPolicy === 'on_demand' || hackerNewsStub || (isContentTooShort && feedPolicy !== 'rss_only'));
  // What the fetch taught the server (the article's picture; a Hacker News story moved to its article) reaches every
  // loaded copy, so the list shows the picture without a reload.
  const adoptLinks = useCallback((full: Entry) => {
    useEntriesStore.getState().patchFetched(entry.id, { url: full.url, comments_url: full.comments_url, image_url: full.image_url });
  }, [entry.id]);
  const adoptLinksRef = useRef(adoptLinks);
  useLayoutEffect(() => { adoptLinksRef.current = adoptLinks; });

  useEffect(() => {
    if (!shouldAutoFetch || readerContent || autoFetchedFor.current === entry.id) return;

    const id = entry.id;
    let cancelled = false;
    let done = false;

    autoFetchedFor.current = id;
    setIsLoadingReader(true);
    setFetchError(null);

    api.fetchOriginalContent(id)
      .then((fullEntry) => {
        if (cancelled) return;
        setReaderContent(fullEntry.content);
        setIsReaderView(true);
        adoptLinksRef.current(fullEntry);
      })
      .catch((error) => {
        if (!cancelled) {
          console.error('Failed to fetch reader view:', error);
          setFetchError('Could not load full article content');
        }
      })
      .finally(() => {
        done = true;
        if (!cancelled) setIsLoadingReader(false);
      });

    return () => {
      cancelled = true;
      // Left before it answered (another story, or the story stopped needing it): it may run again, and nothing stays loading.
      if (!done) {
        if (autoFetchedFor.current === id) autoFetchedFor.current = null;
        setIsLoadingReader(false);
      }
    };
  }, [shouldAutoFetch, entry.id, readerContent]);
  
  // Run the extraction again for a story already in reader view, for stale or poorly extracted content.
  const handleRefreshReaderView = useCallback(async () => {
    if (isLoadingReader) return;
    // force=true re-runs the readability / extraction pipeline
    setIsLoadingReader(true);
    setFetchError(null);
    try {
      const fullEntry = await api.fetchOriginalContent(entry.id, true);
      setReaderContent(fullEntry.content);
      adoptLinksRef.current(fullEntry);
      // Stay in reader view – just update the content
    } catch (e) {
      console.error('Failed to refresh reader view:', e);
      setFetchError('Could not refresh article content');
    } finally {
      setIsLoadingReader(false);
    }
  }, [isLoadingReader, entry.id]);

  // Toggle reader view.
  // – Not in reader view, no cached content → fetch fresh
  // – Not in reader view, cached content → show cached
  // – Already in reader view → back to the feed's own content (the fetched copy is kept for next time)
  const handleToggleReaderView = useCallback(async () => {
    if (isLoadingReader) return;

    if (isReaderView) {
      setIsReaderView(false);
      return;
    }

    if (readerContent) { setIsReaderView(true); return; }

    setIsLoadingReader(true);
    setFetchError(null);
    try {
      const fullEntry = await api.fetchOriginalContent(entry.id);
      setReaderContent(fullEntry.content);
      adoptLinksRef.current(fullEntry);
      setIsReaderView(true);
    } catch (e) {
      console.error('Failed to fetch reader view:', e);
      setFetchError('Could not load full article content');
    }
    finally {
      setIsLoadingReader(false);
    }
  }, [isLoadingReader, isReaderView, readerContent, entry.id]);

  const handleRetryFetch = useCallback(async () => {
    if (isLoadingReader) return;
    setFetchError(null);
    setIsLoadingReader(true);
    try {
      const fullEntry = await api.fetchOriginalContent(entry.id);
      setReaderContent(fullEntry.content);
      adoptLinksRef.current(fullEntry);
      setIsReaderView(true);
    } catch (e) {
      console.error('Failed to fetch reader view:', e);
      setFetchError('Could not load full article content');
    } finally {
      setIsLoadingReader(false);
    }
  }, [isLoadingReader, entry.id]);

  const handleShare = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: entry.title, url: entry.url }); } catch { /* the person closed the share sheet */ }
    } else {
      await navigator.clipboard.writeText(entry.url);
    }
  };

  // Listen: the player puts the story first in Up next and reads it (or toggles it when it is the one loaded)
  const handleListenToArticle = useCallback(() => {
    playNow('story', entry);
  }, [entry]);

  const isTTSPlaying = useTTSStore((s) => s.currentEntry?.id === entry.id && s.isPlaying);
  // Listen was pressed and nothing plays yet: the article is being fetched, the voice is loading, or the first passage renders.
  const isTTSPreparing = useTTSStore((s) => s.fetchingTextFor === entry.id || (s.currentEntry?.id === entry.id && s.generationStatus === 'generating' && s.chunks.length === 0));

  // The full article this reader fetched is what Listen speaks (lib/full-text).
  useEffect(() => {
    if (readerContent) rememberFullText(entry.id, readerContent);
  }, [entry.id, readerContent]);

  // ─── Docked reader: the bar and the reading panel ────────────────
  const discussion = useDiscussion(entry, hasComments);
  const settingsOpen = useSidePanelOpen(READING_PANEL_ID);
  const storyOpen = useSidePanelOpen(STORY_PANEL_ID);
  // The last panel asked for, with the part of the story panel to scroll to. The nonce makes an ask for the same part again count.
  const [panelRequest, setPanelRequest] = useState<(OpenPanel & { nonce: number }) | null>(null);
  const shownRequestRef = useRef<typeof panelRequest>(null);
  const readerLoaded = isReaderView && !!readerContent;
  const displayedContent = (readerLoaded ? readerContent : entry.content) ?? '';
  // Listen is drawn only where the computer voice can read the story (Compass is there and speaks the story's language).
  const canListen = useCanSpeak(entry, displayedContent);
  const dockedKind: PanelKind | null = settingsOpen ? 'settings' : storyOpen ? 'story' : null;
  const openKind: PanelKind | null = cardSurface ? cardKind : dockedKind;
  const openFocus = panelRequest?.kind === openKind ? panelRequest.focus : null;
  const discussionShown = openKind === 'story' && openFocus === 'discussion';

  /** Shows, switches or closes a panel: the full view floats it as a card, the phone raises a sheet, the docked reader uses the shell's side panel. */
  const requestPanel = useCallback((request: OpenPanel) => {
    const current = openKind ? { kind: openKind, focus: openFocus } : null;
    const next = nextPanel(current, request);
    if (cardSurface) setCardKind(next ? next.kind : null);
    if (next) setPanelRequest((prev) => ({ ...next, nonce: (prev?.nonce ?? 0) + 1 }));
    else if (!cardSurface) {
      closeSidePanelIf(READING_PANEL_ID);
      closeSidePanelIf(STORY_PANEL_ID);
    }
  }, [openKind, openFocus, cardSurface, setCardKind]);
  const toggleSettings = useCallback(() => requestPanel({ kind: 'settings', focus: null }), [requestPanel]);
  const toggleStory = useCallback(() => requestPanel({ kind: 'story', focus: null }), [requestPanel]);
  const toggleDiscussion = useCallback(() => requestPanel({ kind: 'story', focus: 'discussion' }), [requestPanel]);
  const openDiscussion = useCallback(() => {
    setPanelRequest((prev) => ({ kind: 'story', focus: 'discussion', nonce: (prev?.nonce ?? 0) + 1 }));
    if (cardSurface) setCardKind('story');
  }, [cardSurface, setCardKind]);

  // Switching between Scroll and Pages moves the reader between the docked column and the full view:
  // the panel that was open comes along, as the shell's side panel or as the card.
  const dockedKindRef = useRef(dockedKind);
  useLayoutEffect(() => { dockedKindRef.current = dockedKind; });
  const cardKindRef = useRef(cardKind);
  useLayoutEffect(() => { cardKindRef.current = cardKind; });
  const wasOverlayRef = useRef(desktopOverlay);
  useEffect(() => {
    if (wasOverlayRef.current === desktopOverlay) return;
    wasOverlayRef.current = desktopOverlay;
    if (desktopOverlay) {
      if (dockedKindRef.current) setCardKind(dockedKindRef.current);
    } else if (cardKindRef.current) {
      const kind = cardKindRef.current;
      setCardKind(null);
      setPanelRequest((prev) => ({ kind, focus: prev?.kind === kind ? prev.focus : null, nonce: (prev?.nonce ?? 0) + 1 }));
    } else {
      setCardKind(null);
    }
  }, [desktopOverlay]);

  // The panel's content is pushed into the shell's side panel slot when asked for, and kept current
  // (another story, reader view loaded) while it stays open. Closing it with its X leaves it closed.
  useEffect(() => {
    if (!isDocked) return;
    const requested = panelRequest !== shownRequestRef.current;
    const openId = useShellStore.getState().sidePanel?.id;
    const ownOpen = openId === READING_PANEL_ID || openId === STORY_PANEL_ID;
    if (!requested && !ownOpen) return;
    shownRequestRef.current = panelRequest;
    const kind: PanelKind = requested && panelRequest ? panelRequest.kind : openId === STORY_PANEL_ID ? 'story' : 'settings';
    const focus = panelRequest?.kind === 'story' ? panelRequest.focus : null;
    if (kind === 'settings') {
      openSidePanel({
        id: READING_PANEL_ID,
        title: 'Reading settings',
        content: <ReadingPanel onClose={() => closeSidePanelIf(READING_PANEL_ID)} />,
      });
    } else {
      openSidePanel({
        id: STORY_PANEL_ID,
        title: storyPanelTitle(focus),
        // The discussion gets room to read: a wide panel with the whole thread.
        size: focus === 'discussion' ? 'wide' : undefined,
        content: (
          <StoryPanel
            entry={entry}
            content={displayedContent}
            readerLoaded={readerLoaded}
            focus={focus}
            focusNonce={panelRequest?.nonce ?? 0}
            onClose={() => closeSidePanelIf(STORY_PANEL_ID)}
          />
        ),
      });
    }
  }, [isDocked, panelRequest, entry, displayedContent, readerLoaded]);

  // The panels belong to the story column: they go when the story closes.
  useEffect(() => {
    if (!isDocked) return;
    return () => {
      closeSidePanelIf(READING_PANEL_ID);
      closeSidePanelIf(STORY_PANEL_ID);
    };
  }, [isDocked]);

  // The full view's X, Back and Esc in a lifted story go back to the pane; anywhere else they close the story.
  const handleClose = desktopOverlay && lifted ? drop : onClose;
  const handleFullView = lifted ? drop : () => lift(entry.id);
  // F and More › Full view exist in the pane (it lifts) and in the lifted view (it falls back); an e-ink full view has no pane to go back to.
  const canFullView = isDocked || (desktopOverlay && lifted);

  const barHandlers: ReaderBarActions & ReaderBarExtraActions = {
    previous: () => onPreviousEntry?.(),
    next: () => onNextEntry?.(),
    listen: handleListenToArticle,
    toggleReaderView: () => void handleToggleReaderView(),
    refreshReaderView: () => void handleRefreshReaderView(),
    // The phone shows the discussion in its own screen; the other surfaces in the story panel.
    toggleDiscussion: phoneChrome ? () => { setShowComments(true); setCardKind(null); } : toggleDiscussion,
    toggleStoryPanel: toggleStory,
    togglePanel: toggleSettings,
    toggleReadLater: () => void toggleReadLater(entry),
    toggleRead: () => (isUnread ? onMarkAsRead(entry.id) : onMarkAsUnread(entry.id)),
    share: () => void handleShare(),
    openOriginal: () => { window.open(entry.url, '_blank', 'noopener,noreferrer'); },
    close: handleClose,
    fullView: handleFullView,
  };
  // The bar keeps one set of callbacks that always reach the latest handlers.
  const barHandlersRef = useRef(barHandlers);
  useLayoutEffect(() => { barHandlersRef.current = barHandlers; });
  // eslint-disable-next-line react-hooks/refs -- the ref is only read when a bar button is pressed, never to render
  const [stableActions] = useState(() => latestBarActions(barHandlersRef));
  const barActions = useMemo(() => {
    if (canFullView) return stableActions;
    const rest = { ...stableActions };
    delete rest.fullView;
    return rest;
  }, [canFullView, stableActions]);

  const session = useMemo<ReaderBarSession>(() => ({
    entry,
    hasPrevious,
    hasNext,
    isUnread,
    isReaderView,
    isLoadingReader,
    canUseReaderView,
    hasComments,
    isListening: isTTSPlaying,
    canListen,
    isPreparingListen: isTTSPreparing,
    discussionShown,
    commentCount: discussion.data?.count,
    surface: isDocked ? 'pane' : phoneChrome ? 'phone' : 'full',
    lifted: desktopOverlay && lifted,
    actions: barActions,
  }), [entry, hasPrevious, hasNext, isUnread, isReaderView, isLoadingReader, canUseReaderView, hasComments, isTTSPlaying, canListen, isTTSPreparing, discussionShown, discussion.data?.count, isDocked, phoneChrome, desktopOverlay, lifted, barActions]);

  // Every surface publishes its state: the shell's docked bar reads it, and so does the full view's bar.
  const setBarSession = useReaderBarStore((s) => s.setSession);
  const clearBarSession = useReaderBarStore((s) => s.clearSession);
  useEffect(() => {
    return () => clearBarSession(entry.id);
  }, [entry.id, clearBarSession]);
  useEffect(() => {
    setBarSession(session);
  }, [session, setBarSession]);

  useStoryShortcuts({
    enabled: !phoneChrome,
    onListen: canListen ? handleListenToArticle : undefined,
    onToggleStory: toggleStory,
    onToggleSettings: toggleSettings,
    onFullView: canFullView ? handleFullView : undefined,
  });

  // What the story header shows next to Listen: how many comments, which opens them where this layout keeps them.
  const discussionChip = hasComments && discussion.data
    ? {
        label: `${discussion.data.count} comments on ${SOURCE_LABEL[discussion.data.source]}`,
        onOpen: isDocked || desktopOverlay
          ? openDiscussion
          : () => { setShowComments(true); setCardKind(null); },
      }
    : undefined;

  // Common button class for header (shared between mobile and desktop)
  const btnClass = "flex items-center justify-center w-8 h-8 rounded-full text-[var(--color-text-secondary)] hover:bg-white/10 transition-colors";

  // ─── Swipe-down-to-close (mobile) ────────────────────────────────
  // Reading progress: from 5 %, never 0 (the store keeps only the newest 50, so merely opening a story must not evict one); a
  // finished story stays finished when it is scrolled back through; 95 % finishes it.
  // The scroll hook that owns the scroller takes this callback, so the scroller is reached through a holder filled just after.
  const scrollerHolder = useRef<RefObject<HTMLElement | null> | null>(null);
  const reportProgress = (fraction: number) => {
    if (fraction < STARTED_AT) return;
    const known = getStoryProgress(entry.id);
    if (known && known.fraction >= FINISHED_AT && fraction < FINISHED_AT) return;
    if (known && Math.abs(known.fraction - fraction) < 0.005) return;
    saveStoryProgress(entry, fraction, undefined, firstVisibleBlock(scrollerHolder.current?.current ?? null, isPaginated));
    if (fraction >= FINISHED_AT) markStoryFinished(entry.id);
  };
  const { scrollRef, progressRef } = useArticleScrollProgress(entry.id, isPaginated ? 'horizontal' : 'vertical', reportProgress);
  useLayoutEffect(() => { scrollerHolder.current = scrollRef; });

  // The card past the last page: the first forward turn from the last page shows it, the next one opens the story.
  // How far down a scrolling pane story is, for its foot line ("40 % read"); the paged readers read their pages instead.
  const [readFraction, setReadFraction] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!isDocked || !el) return;
    const onScroll = () => {
      const extent = el.scrollHeight - el.clientHeight;
      const next = extent > 0 ? Math.min(Math.max(Math.round((el.scrollTop / extent) * 100) / 100, 0), 1) : 0;
      setReadFraction((prev) => (prev === next ? prev : next));
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => el.removeEventListener('scroll', onScroll);
  }, [isDocked, entry.id, scrollRef]);
  const [nextCardShown, setNextCardShown] = useState(false);
  const nextCardShownRef = useRef(false);
  const nextCardAtRef = useRef(0);
  const hideNextCard = useCallback(() => {
    nextCardShownRef.current = false;
    setNextCardShown(false);
  }, []);
  // The next-story card hides when the story or the layout changes (state adjusted during render, the flag in a layout effect).
  const nextCardKey = `${entry.id}|${isPaginated}`;
  const [seenNextCardKey, setSeenNextCardKey] = useState(nextCardKey);
  if (seenNextCardKey !== nextCardKey) {
    setSeenNextCardKey(nextCardKey);
    setNextCardShown(false);
  }
  useLayoutEffect(() => { nextCardShownRef.current = false; }, [nextCardKey]);
  const showNextCard = () => {
    if (nextCardShownRef.current) return;
    nextCardShownRef.current = true;
    nextCardAtRef.current = performance.now();
    setNextCardShown(true);
    // Reaching the card finishes the story; markStoryFinished is a no-op without a record, so save one first.
    saveStoryProgress(entry, 1);
    markStoryFinished(entry.id);
  };
  const [pullDismiss, setPullDismiss] = useState(0); // 0..1 progress
  const [dismissDir, setDismissDir] = useState<'down' | 'up' | 'right' | null>(null);
  const pullRef = useRef({
    startX: 0,
    startY: 0,
    active: false,
    pulling: false,
    direction: null as 'down' | 'up' | 'right' | null,
    canDown: false,
    canUp: false,
    canRight: false,
  });
  const paginatedTouchRef = useRef({
    startX: 0,
    startY: 0,
    startTime: 0,
    active: false,
    handled: false,
    axisLocked: null as 'horizontal' | 'vertical' | null,
    // How this gesture moves the page, decided once the axis locks horizontal:
    // 'follow' drags the content under the finger, 'threshold' turns the page
    // once the travel passes a distance (the E-ink / single-page fallback).
    dragMode: 'undecided' as 'undecided' | 'follow' | 'threshold',
  });
  const suppressSyntheticClickUntilRef = useRef(0);

  // ─── Pagination ─────────────────────────────────────────────────
  const {
    pageNavState,
    effectiveColumnCount,
    handlePrevPage: turnPrevPage,
    handleNextPage: turnNextPage,
    goToPage,
    sections,
    beginPageDrag,
    movePageDrag,
    endPageDrag,
    cancelPageDrag,
    paginatedArticleStyle,
    trailingBlankColumns,
  } = useArticlePagination({
    entryId: entry.id,
    isPaginated,
    einkMode,
    scrollRef,
    columnCount: articleTypography.columnCount,
    maxWidth: articleTypography.maxWidth,
    onPastEnd: showNextCard,
    measureDeps: [isLoadingReader, isReaderView, readerContent, showComments, showTypography, isOverlayReaderLayout, isLandscape, articleTypography.maxWidth],
  });

  // Handoff: another device is further on in this story. Continue goes to its paragraph (or its fraction when it named none).
  const { offer: handoffOffer, resolve: resolveHandoff } = useHandoffOffer(entry.id);
  const jumpToRemote = (remote: RemoteProgress) => {
    const el = scrollRef.current;
    if (!el) return;
    const pos = remote.paragraph != null ? blockPosition(el, remote.paragraph) : null;
    if (isPaginated) {
      const total = Math.max(pageNavState.totalPages, 1);
      const page = pos ? Math.floor((pos.left + 1) / (el.scrollWidth / total)) : Math.round(remote.fraction * (total - 1));
      hideNextCard();
      goToPage(Math.min(Math.max(page, 0), total - 1));
    } else {
      el.scrollTo({ top: pos ? Math.max(0, pos.top - 12) : remote.fraction * (el.scrollHeight - el.clientHeight) });
    }
  };
  const handoffNode = handoffOffer ? (
    <SyncPositionToast
      visible
      position={null}
      message={handoffOffer.message}
      acceptLabel="Continue"
      dismissLabel="Start over"
      onAccept={() => {
        jumpToRemote(handoffOffer.remote);
        resolveHandoff();
      }}
      onDismiss={() => {
        const el = scrollRef.current;
        if (el) {
          if (isPaginated) goToPage(0);
          else el.scrollTo({ top: 0 });
        }
        resolveHandoff();
      }}
    />
  ) : null;

  // With the card up, the next turn opens the story it offers (a beat after it appeared, so a trackpad's tail does not skip it), and Prev puts the card away.
  const canOpenNext = Boolean(nextEntry) && Boolean(onNextEntry);
  const handleNextPage = useCallback(() => {
    if (nextCardShownRef.current) {
      if (performance.now() - nextCardAtRef.current < 400) return;
      if (canOpenNext) onNextEntry?.();
      return;
    }
    turnNextPage();
  }, [canOpenNext, onNextEntry, turnNextPage]);
  const handlePrevPage = useCallback(() => {
    if (nextCardShownRef.current) {
      hideNextCard();
      return;
    }
    turnPrevPage();
  }, [hideNextCard, turnPrevPage]);

  // The trackpad drags the page like a finger and settles when the gesture
  // goes quiet; beginPageDrag declining (E-ink) falls back to threshold turns.
  const wheelFollow = useMemo(() => ({
    begin: beginPageDrag,
    move: movePageDrag,
    end: endPageDrag,
  }), [beginPageDrag, endPageDrag, movePageDrag]);

  usePaginationWheel(scrollRef, handleNextPage, handlePrevPage, isPaginated, { follow: wheelFollow });

  // Page keys exist only where the story turns pages, so Space and the arrows scroll natively in the pane.
  useReaderKeyboard({
    nextPage: handleNextPage,
    prevPage: handlePrevPage,
  }, isPaginated);

  // Focus the reader on mount for keyboard navigation
  useEffect(() => {
    requestAnimationFrame(() => scrollRef.current?.focus({ preventScroll: true }));
  }, [scrollRef]);

  const shouldIgnorePaginatedTap = useCallback((target: EventTarget | null) => {
    const element = target instanceof HTMLElement ? target : null;
    return Boolean(element?.closest('a, button, input, textarea, select, summary, details, [role="button"], [data-ignore-reader-tap]'));
  }, []);

  const handlePaginatedTap = useCallback((clientX: number, currentTarget: HTMLElement, target: EventTarget | null) => {
    if (!isPaginated || shouldIgnorePaginatedTap(target)) return false;
    if (window.getSelection?.()?.toString()) return false;

    const rect = currentTarget.getBoundingClientRect();
    const action = getTapZoneAction(clientX, rect);

    if (action === 'prev') { handlePrevPage(); return true; }
    if (action === 'next') { handleNextPage(); return true; }
    if (action === 'toggle') { setShowNavButtons(prev => !prev); return true; }
    return false;
  }, [handleNextPage, handlePrevPage, isPaginated, setShowNavButtons, shouldIgnorePaginatedTap]);


  const handleArticleTouchStart = useCallback((e: React.TouchEvent<HTMLElement>) => {
    if (isPaginated) {
      const touch = e.touches[0];
      if (!touch) return;

      paginatedTouchRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        active: true,
        handled: false,
        axisLocked: null,
        dragMode: 'undecided',
      };
      return;
    }

    const el = scrollRef.current;
    if (!el) return;
    const touch = e.touches[0];
    const atTop = el.scrollTop <= 0;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
    const fromLeftEdge = touch.clientX <= LEFT_EDGE_DISMISS_WIDTH_PX;
    if (!atTop && !atBottom && !fromLeftEdge) return;
    pullRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      active: true,
      pulling: false,
      direction: null,
      canDown: atTop,
      canUp: atBottom,
      canRight: fromLeftEdge,
    };
  }, [isPaginated, scrollRef]);

  const handleArticleTouchMove = useCallback((e: React.TouchEvent<HTMLElement>) => {
    if (isPaginated) {
      const touchState = paginatedTouchRef.current;
      if (!touchState.active || touchState.handled) return;

      const touch = e.touches[0];
      if (!touch) return;

      const dx = touch.clientX - touchState.startX;
      const dy = touch.clientY - touchState.startY;

      if (touchState.axisLocked === null) {
        if (Math.abs(dx) < SWIPE_AXIS_LOCK_PX && Math.abs(dy) < SWIPE_AXIS_LOCK_PX) {
          return;
        }

        touchState.axisLocked = isHorizontalSwipe(dx, dy) ? 'horizontal' : 'vertical';
      }

      if (touchState.axisLocked !== 'horizontal') return;

      e.preventDefault();

      if (touchState.dragMode === 'undecided') {
        // Prefer dragging the page under the finger; fall back to a discrete
        // turn where that is not possible (E-ink, single-page articles).
        touchState.dragMode = beginPageDrag() ? 'follow' : 'threshold';
      }

      if (touchState.dragMode === 'follow') {
        movePageDrag(dx);
        return;
      }

      if (Math.abs(dx) < SWIPE_COMMIT_DISTANCE_PX) {
        return;
      }

      touchState.handled = true;
      touchState.active = false;
      suppressSyntheticClickUntilRef.current = Date.now() + SYNTHETIC_CLICK_SUPPRESS_MS;

      if (dx < 0) {
        handleNextPage();
      } else {
        handlePrevPage();
      }
      return;
    }

    const p = pullRef.current;
    if (!p.active) return;
    const el = scrollRef.current;
    if (!el) return;

    const touch = e.touches[0];
    const dx = touch.clientX - p.startX;
    const dy = touch.clientY - p.startY;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    if (!p.direction) {
      if (absDx < 8 && absDy < 8) return;
      if (absDy > absDx * 1.2 && dy > 0 && p.canDown) {
        p.direction = 'down';
      } else if (absDy > absDx * 1.2 && dy < 0 && p.canUp) {
        p.direction = 'up';
      } else if (absDx > absDy * 1.2 && dx > 0 && p.canRight) {
        p.direction = 'right';
      } else {
        p.active = false;
        return;
      }
      p.pulling = true;
      setDismissDir(p.direction);
    }

    if (p.direction === 'down' && el.scrollTop <= 0) {
      const distance = Math.min(dy, 200);
      setPullDismiss(distance > 0 ? distance / 150 : 0);
    } else if (p.direction === 'up' && el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
      const distance = Math.min(-dy, 200);
      setPullDismiss(distance > 0 ? distance / 150 : 0);
    } else if (p.direction === 'right') {
      const distance = Math.min(dx, 200);
      setPullDismiss(distance > 0 ? distance / 150 : 0);
    }
  }, [beginPageDrag, handleNextPage, handlePrevPage, isPaginated, movePageDrag, scrollRef]);

  const handleArticleTouchEnd = useCallback((e: React.TouchEvent<HTMLElement>) => {
    if (isPaginated) {
      const touchState = paginatedTouchRef.current;
      if (!touchState.active && !touchState.handled) return;

      const wasHandled = touchState.handled;
      const wasFollowing = touchState.dragMode === 'follow';

      touchState.active = false;
      touchState.handled = false;
      touchState.axisLocked = null;
      touchState.dragMode = 'undecided';

      if (wasHandled) {
        return;
      }

      const touch = e.changedTouches[0];
      if (!touch) return;

      const dx = touch.clientX - touchState.startX;
      const dy = touch.clientY - touchState.startY;
      const duration = Date.now() - touchState.startTime;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      // The page has been tracking the finger, so the only thing left is to
      // settle onto whichever page it is now nearest (or the next one, on a flick).
      if (wasFollowing) {
        suppressSyntheticClickUntilRef.current = Date.now() + SYNTHETIC_CLICK_SUPPRESS_MS;
        endPageDrag(dx, duration);
        return;
      }

      if (isHorizontalSwipe(dx, dy) && shouldCommitSwipe(dx, duration)) {
        suppressSyntheticClickUntilRef.current = Date.now() + SYNTHETIC_CLICK_SUPPRESS_MS;
        if (dx < 0) {
          handleNextPage();
        } else {
          handlePrevPage();
        }
        return;
      }

      if (
        absDx <= PAGINATION_TAP_MAX_DISTANCE_PX
        && absDy <= PAGINATION_TAP_MAX_DISTANCE_PX
        && duration <= PAGINATION_TAP_MAX_DURATION_MS
      ) {
        const handled = handlePaginatedTap(touch.clientX, e.currentTarget, e.target);
        if (handled) {
          suppressSyntheticClickUntilRef.current = Date.now() + SYNTHETIC_CLICK_SUPPRESS_MS;
        }
      }

      return;
    }

    const p = pullRef.current;
    p.active = false;
    p.pulling = false;
    p.direction = null;
    if (pullDismiss >= 1) {
      onClose();
    }
    setPullDismiss(0);
    setDismissDir(null);
}, [endPageDrag, handleNextPage, handlePaginatedTap, handlePrevPage, isPaginated, onClose, pullDismiss]);

  /**
   * A cancelled touch (the OS taking over, e.g. a system edge gesture) is not a
   * release, so the page falls back to where the drag began rather than turning.
   */
  const handleArticleTouchCancel = useCallback((e: React.TouchEvent<HTMLElement>) => {
    const touchState = paginatedTouchRef.current;
    if (isPaginated && touchState.dragMode === 'follow') {
      touchState.active = false;
      touchState.handled = false;
      touchState.axisLocked = null;
      touchState.dragMode = 'undecided';
      cancelPageDrag();
      return;
    }
    handleArticleTouchEnd(e);
  }, [cancelPageDrag, handleArticleTouchEnd, isPaginated]);

  const handleArticleClick = useCallback((e: React.MouseEvent<HTMLElement>) => {
    if (!isPaginated) return;

    if (Date.now() < suppressSyntheticClickUntilRef.current) {
      e.preventDefault();
      suppressSyntheticClickUntilRef.current = 0;
      return;
    }

    if (handlePaginatedTap(e.clientX, e.currentTarget, e.target)) {
      e.preventDefault();
    }
  }, [handlePaginatedTap, isPaginated]);
  // The desktop full view sets its page in the reader's width (one column, or two side by side), centred, under the bar and above the
  // foot line. The gutters are the article's padding, which the pagination already measures around; a mask hides the pages
  // beside the one on show.
  const pagedColumnStyle: CSSProperties | undefined = desktopOverlay && isPaginated
    ? (() => {
        const pageMax = effectiveColumnCount === 2 ? articleTypography.maxWidth * 2 + 40 : articleTypography.maxWidth;
        const gutter = `max(24px, calc((100% - ${pageMax}px) / 2))`;
        const mask = `linear-gradient(90deg, transparent ${gutter}, #000 ${gutter}, #000 calc(100% - ${gutter}), transparent calc(100% - ${gutter}))`;
        return {
          paddingInline: gutter,
          paddingTop: 12,
          paddingBottom: 8,
          WebkitMaskImage: mask,
          maskImage: mask,
        };
      })()
    : undefined;
  // The foot line: the reading time left, from the page turned to (or the part of the story still below, when it scrolls).
  const pagedTone = { dark: isReaderDark, fg: getEpubReaderTheme(readerTheme).fg };
  const storyMinutes = Math.max(1, Math.ceil(countWords(stripHtml(displayedContent)) / READ_WPM));
  // Section ticks sit where the fill does at that page (page / (totalPages - 1)); a click goes there.
  const footerTicks: FooterTick[] = isPaginated && desktopOverlay
    ? sections.map((t, i) => ({ key: i, fraction: t.fraction, title: t.title, onGo: () => { hideNextCard(); goToPage(t.page); } }))
    : [];
  const pagesLeftFraction = pageNavState.totalPages > 0 ? (pageNavState.totalPages - pageNavState.currentPage) / pageNavState.totalPages : 1;
  const minutesLeftLabel = (fractionLeft: number) => `${Math.max(1, Math.ceil(storyMinutes * fractionLeft))} min left`;
  const minutesLabel = minutesLeftLabel(isPaginated ? pagesLeftFraction : 1 - readFraction);
  const pagesFraction = pageNavState.totalPages > 1 ? pageNavState.currentPage / (pageNavState.totalPages - 1) : 0;

  // The edge arrows are faint until the pointer is within reach of their side: the stage tells the stylesheet which side, with no re-render per move.
  const handleStagePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    event.currentTarget.dataset.near = x < EDGE_REACH_PX ? 'prev' : x > box.width - EDGE_REACH_PX ? 'next' : '';
  };
  const handleStagePointerLeave = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.dataset.near = '';
  };

  // Right-click inside the story opens the More list at the pointer; links, images and a text selection keep the native menu.
  const handleContextMenu = (event: React.MouseEvent<HTMLElement>) => {
    if (phoneChrome) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('a, img, video, audio, input, textarea, select')) return;
    if (window.getSelection()?.toString()) return;
    event.preventDefault();
    setContextMenu({ x: event.clientX, y: event.clientY });
  };
  const contextMenuNode = contextMenu ? (
    <StoryMoreMenu
      session={session}
      hidden={CONTEXT_MENU_ACTIONS.filter((id) => (id === 'readerview' ? canUseReaderView : id === 'discussion' ? hasComments : true))}
      surface={desktopOverlay ? 'full' : 'pane'}
      x={contextMenu.x}
      y={contextMenu.y}
      onClose={() => setContextMenu(null)}
    />
  ) : null;

  // =========================================================================
  // THE FULL VIEW AND THE PHONE: a full-screen surface
  // =========================================================================
  if (isOverlayReaderLayout) {
    const pullOffset = Math.min(pullDismiss * 100, 100);
    const pullScale = 1 - Math.min(pullDismiss, 1) * 0.02;
    const pullOpacity = 1 - Math.min(pullDismiss, 1) * 0.08;
    const pullTransform = dismissDir === 'up'
      ? `translateY(-${pullOffset}px) scale(${pullScale})`
      : dismissDir === 'right'
        ? `translateX(${pullOffset * 2}px) scale(${pullScale})`
        : `translateY(${pullOffset}px) scale(${pullScale})`;

    const overlay = (
      <div
        className={cn(
          'fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden bg-[var(--color-surface-primary)]',
          'reader-page-surface',
          phoneChrome && 'pr-phone',
          !einkMode && 'lh-fade-in'
        )}
        style={pullDismiss > 0 ? {
          ...readerSurfaceVars,
          transform: pullTransform,
          opacity: pullOpacity,
          borderRadius: '12px',
          transition: 'none',
          overflow: 'hidden',
        } : readerSurfaceVars}
      >
        {/* Phone: a coral hairline on top. The desktop full view draws its progress line in the footer below. */}
        {phoneChrome && (
          <div className="absolute top-0 left-0 right-0 z-[70] pointer-events-none h-[3px]">
            <div
              ref={progressRef}
              className="h-full bg-[var(--coral)]"
              style={{ width: '0%' }}
            />
          </div>
        )}

        {/* The one bar: in its phone skin (Back, the feed pill, Previous and Next, the capsule), or docked across the top of the full view */}
        {phoneChrome ? (
          <div className="absolute top-0 left-0 right-0 z-50 h-0 overflow-visible pointer-events-none">
            <StoryBar
              skin="phone"
              session={session}
              settingsOpen={cardKind === 'settings'}
              onMore={() => setMoreOpen(true)}
            />
          </div>
        ) : (
          <div className="pr-bar">
            <StoryBar
              skin="docked"
              session={session}
              settingsOpen={cardKind === 'settings'}
              showExit
              exitLabel={fromToday ? 'Back to Today' : undefined}
              crumbLead={fromToday ? 'Today' : undefined}
              crumbSection={fromToday ? todaySection : undefined}
            />
          </div>
        )}

        {/* Pull-dismiss indicators */}
        {pullDismiss > 0 && dismissDir === 'down' && (
          <div className="absolute top-[env(safe-area-inset-top)] left-1/2 -translate-x-1/2 z-[60] pt-2 pointer-events-none">
            <div
              className="w-10 h-1 rounded-full bg-[var(--color-text-tertiary)]"
              style={{ opacity: Math.min(pullDismiss, 1), transform: `scaleX(${0.5 + pullDismiss * 0.5})` }}
            />
          </div>
        )}
        {pullDismiss > 0 && dismissDir === 'up' && (
          <div className="absolute bottom-[env(safe-area-inset-bottom,0px)] left-1/2 -translate-x-1/2 z-[60] pb-2 pointer-events-none">
            <div
              className="w-10 h-1 rounded-full bg-[var(--color-text-tertiary)]"
              style={{ opacity: Math.min(pullDismiss, 1), transform: `scaleX(${0.5 + pullDismiss * 0.5})` }}
            />
          </div>
        )}
        {pullDismiss > 0 && dismissDir === 'right' && (
          <div className="absolute left-2 top-1/2 -translate-y-1/2 z-[60] pointer-events-none">
            <div
              className="w-1 h-10 rounded-full bg-[var(--color-text-tertiary)]"
              style={{ opacity: Math.min(pullDismiss, 1), transform: `scaleY(${0.5 + pullDismiss * 0.5})` }}
            />
          </div>
        )}
        
        {/* Content - article header clearance is handled inside ArticleContent */}
        <div
          className="pr-stage relative flex-1 min-h-0"
          onPointerMove={desktopOverlay && isPaginated ? handleStagePointerMove : undefined}
          onPointerLeave={desktopOverlay && isPaginated ? handleStagePointerLeave : undefined}
        >
          <article
            ref={scrollRef}
            tabIndex={-1}
            className={cn(
              'h-full min-h-0 overscroll-y-contain outline-none relative',
              isPaginated
                ? 'overflow-x-hidden overflow-y-hidden overscroll-x-contain'
                : 'overflow-y-auto',
              // Rests clear of the home bar at the end of the story (the controls float on top)
              phoneChrome && !isPaginated && 'pb-[calc(24px+env(safe-area-inset-bottom))]'
            )}
            onTouchStart={handleArticleTouchStart}
            onTouchMove={handleArticleTouchMove}
            onTouchEnd={handleArticleTouchEnd}
            onTouchCancel={handleArticleTouchCancel}
            onClick={handleArticleClick}
            onContextMenu={handleContextMenu}
            style={isPaginated
              ? { ...paginatedArticleStyle, ...pagedColumnStyle }
              : { WebkitOverflowScrolling: 'touch' }}
          >
            <ArticleContent 
              entry={entry} 
              effectiveColumnCount={effectiveColumnCount}
              paginated={isPaginated}
                paginatedTrailingBlankColumns={trailingBlankColumns}
              className={cn(isPaginated && 'h-full')}
              isReaderViewControlled={isReaderView}
              isLoadingReaderControlled={isLoadingReader}
              readerContentControlled={readerContent}
              onToggleReaderViewControlled={handleToggleReaderView}
              fetchError={fetchError}
              onRetryFetch={handleRetryFetch}
              onListen={canListen ? handleListenToArticle : undefined}
              isListening={isTTSPlaying}
              isPreparingListen={isTTSPreparing}
              discussionChip={discussionChip}
            />
            {isPaginated && (
              <div aria-hidden="true" style={{ position: 'absolute', top: 0, left: 0, width: 'var(--article-scroll-width, 100%)', height: '1px', pointerEvents: 'none' }} />
            )}
          </article>

          {/* Edge arrows over the page on the desktop only; the phone turns pages by tap zone and swipe. */}
          {isPaginated && desktopOverlay && (
            <ReaderNavButtons
              onPrev={handlePrevPage}
              onNext={handleNextPage}
              canGoPrev={pageNavState.canPrev}
              canGoNext={pageNavState.canNext}
              className={cn('z-[55] pr-edge', cardOpen && 'pr-edge-off')}
              visible={!cardOpen}
              einkMode={einkMode}
              variant="edge"
            />
          )}

        </div>

        {/* The phone's foot line: in flow under the page, so the page ends above it and no line of text runs behind it. */}
        {phoneChrome && isPaginated && pageNavState.totalPages > 1 && (
          <div className="pr-phone-foot">
            <ReaderFooter
              skin="line"
              visible
              tone={pagedTone}
              label={pageLabel(pageNavState.currentPage, pageNavState.columnTotal, 1)}
              rightLabel={minutesLabel}
              fraction={pagesFraction}
              ticks={[]}
              live
              testId="phone-page-count"
              labelTestId="phone-page-label"
            />
          </div>
        )}

        {desktopOverlay && (
          <ReaderFooter
            skin="line"
            visible
            tone={pagedTone}
            label={isPaginated && pageNavState.totalPages > 0 ? pageLabel(pageNavState.currentPage, pageNavState.columnTotal, effectiveColumnCount) : ''}
            rightLabel={minutesLabel}
            fillRef={progressRef}
            ticks={footerTicks}
            live
            leftTestId="reader-left"
          />
        )}

        {isPaginated && nextCardShown && (
          <NextStoryTile
            next={nextEntry}
            viewName={viewName}
            onOpen={() => onNextEntry?.()}
            onClose={onClose}
          />
        )}

        {desktopOverlay && cardKind && (
          <PagedReadingCard
            kind={cardKind}
            entry={entry}
            content={displayedContent}
            readerLoaded={readerLoaded}
            focus={panelRequest?.kind === 'story' ? panelRequest.focus : null}
            focusNonce={panelRequest?.nonce ?? 0}
            onClose={() => setCardKind(null)}
          />
        )}

        {phoneChrome ? (
          <>
            <PhoneMoreSheet open={moreOpen} session={session} onOpenFeed={onOpenFeed} onClose={() => setMoreOpen(false)} />
            {cardKind ? (
              <PhonePanelSheet
                kind={cardKind}
                entry={entry}
                content={displayedContent}
                readerLoaded={readerLoaded}
                focus={panelRequest?.kind === 'story' ? panelRequest.focus : null}
                focusNonce={panelRequest?.nonce ?? 0}
                onClose={() => setCardKind(null)}
              />
            ) : null}
          </>
        ) : null}

                {/* Mobile Comments Overlay */}
        {phoneChrome && showComments && hasComments && (
          <div className={cn(
            "fixed inset-0 z-[60]",
            "bg-[var(--color-surface-primary)]",
            !einkMode && 'lh-fade-in',
            'flex flex-col'
          )}>
            {/* Comments Floating Header */}
            <div className={cn(
              "absolute top-0 left-0 right-0 z-10 h-0 overflow-visible pointer-events-none",
              "pt-[env(safe-area-inset-top)]"
            )}>
              <div className="flex items-center gap-2 px-3 py-3 pointer-events-auto">
                <div className="glass-panel-nav flex items-center px-1 py-1">
                  <button
                    onClick={() => setShowComments(false)}
                    className={btnClass}
                    aria-label="Back to article"
                  >
                    <LineIcon name="back" size={18} inherit />
                  </button>
                </div>
                <div className="glass-panel-nav flex items-center px-2.5 py-1.5">
                  <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                    Discussion
                  </span>
                </div>
              </div>
            </div>
            
            {/* Comments Content — top padding must clear safe-area + floating header */}
            <div className="flex-1 overflow-y-auto" style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 3.5rem)' }}>
              <CommentsPanel entry={entry} className="h-full" />
            </div>
          </div>
        )}
        
        {contextMenuNode}
        {handoffNode}
      </div>
    );
    return overlay;
  }

  // =========================================================================
  // THE PANE (and over the list in a narrow stage): the story column. The bar above it and the panel beside it live in the shell.
  // =========================================================================
  return (
    <div
      className="reader-page-surface relative flex flex-col h-full"
      style={readerSurfaceVars}
    >
      {/* Reading progress: a coral hairline on the bar's bottom edge, under the story */}
      <div className="lh-reader-prog" aria-hidden="true" data-testid="reader-progress">
        <div ref={progressRef} style={{ width: '0%' }} />
      </div>

      <div className="relative flex-1 min-w-0 overflow-hidden">
        <article
          ref={scrollRef}
          tabIndex={-1}
          className="h-full min-w-0 outline-none relative overflow-y-auto"
          onTouchStart={handleArticleTouchStart}
          onTouchMove={handleArticleTouchMove}
          onTouchEnd={handleArticleTouchEnd}
          onTouchCancel={handleArticleTouchCancel}
          onContextMenu={handleContextMenu}
        >
          <ArticleContent
            entry={entry}
            effectiveColumnCount={effectiveColumnCount}
            paginated={isPaginated}
            isReaderViewControlled={isReaderView}
            isLoadingReaderControlled={isLoadingReader}
            readerContentControlled={readerContent}
            onToggleReaderViewControlled={handleToggleReaderView}
            fetchError={fetchError}
            onRetryFetch={handleRetryFetch}
            onListen={canListen ? handleListenToArticle : undefined}
            isListening={isTTSPlaying}
              isPreparingListen={isTTSPreparing}
            discussionChip={discussionChip}
          />
        </article>
      </div>
      <ReaderFooter
        skin="line"
        visible
        tone={pagedTone}
        label={`${Math.round(readFraction * 100)} % read`}
        rightLabel={minutesLabel}
        fraction={readFraction}
        ticks={[]}
        testId="reader-foot"
        labelTestId="reader-percent"
      />
      {contextMenuNode}
      {handoffNode}
    </div>
  );
}
