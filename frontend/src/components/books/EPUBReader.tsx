/**
 * EPUBReader Component — Full-window EPUB reader
 *
 * Uses shared reader infrastructure for consistent UX across the readers.
 *
 * Features:
 * - Full-window display with shared gesture handling (swipe, pinch, trackpad)
 * - Shared page transition animations (slide-left/right with enter animations)
 * - Shared navigation buttons (desktop chevrons) and keyboard shortcuts
 * - 1-page vs 2-page spread mode (a spread on wide screens)
 * - Advanced typography panel (font, size, line height, margins, etc.)
 * - CFI-based progress tracking with page numbers from epub locations; a saved percentage without a CFI resumes by
 *   percentage once locations exist, and nothing is saved until the saved position is on screen (readerResume.ts)
 * - Reading time estimates (chapter + book)
 * - Text selection highlights
 * - Dark/light mode
 * - Table of contents sidebar
 */

import { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from 'react';
import { cn } from '@/lib/utils';
import { LineIcon } from '@/icons/LineIcon';
import { api } from '@/api/client';
import { useBooksStore } from '@/stores/books';
import { useSettingsStore } from '@/stores/settings';
import type { EpubReaderTheme } from '@/stores/settings';
import { getEpubReaderTheme } from '@/lib/epub-reader-themes';
import { HandoffPicture } from '@/components/pictures/LazyPictures';
import { LightsOut } from './LightsOut';
import type { Book } from '@/types/api';
import ePub, { EpubCFI } from 'epubjs';
import type { Book as EpubBook, Rendition, Contents, Location as EpubLocation } from 'epubjs';
import { bookInternals, contentsEvents, renditionInternals, type EpubRenderOptions } from './epubInternals';
import { applyEpubjsPatches } from '@/lib/epubjs-patches';
import {
  useReaderGestures,
  useReaderAnimation,
  useReaderKeyboard,
  ReaderNavButtons,
  SyncPositionToast,
  useAutoHideControls,
} from '@/components/reader';
import { getTapZoneAction } from '@/components/reader/tap-zones';
import {
  SWIPE_FOLLOW_EDGE_DAMPING,
  SWIPE_SETTLE_MS,
  WHEEL_GESTURE_END_MS,
  isHorizontalSwipe,
  shouldCommitFollowSwipe,
  shouldCommitSwipe,
} from '@/components/reader/swipe-follow';
import { useRemoteProgressSync } from '@/hooks/useRemoteProgressSync';
import { ReadingCard } from '@/components/reader/ReadingCard';
import { DEFAULT_TYPOGRAPHY, type TypographySettings } from '@/lib/typography';
import { pageChoices, pageChoicesNote } from '@/lib/reader-panel';
import { blockOf, firstBlockAt, holdBlock, scrollToLeftPage } from './keepPlace';
import { applyChoice, themeChoice } from '@/lib/theme';
import { getCachedBlob, removeOfflineItem, saveBookOffline, saveBookOfflineData, setOfflineItemRetention } from '@/lib/offline/blob-cache';
import { useOfflineRegistry } from '@/stores/offline';
import { useConnectivityStore } from '@/stores/connectivity';
import { EPUB_FONT_FACE_CSS, getEpubFontStack, normalizeEpubFontValue } from '@/lib/epub-fonts';
import { hidePicturelessFigures } from '@/lib/epub-figures';
import { deleteCachedEpubLocations, readCachedEpubLocations, writeCachedEpubLocations } from '@/lib/epub-locations-cache';
import { OPEN_TIMEOUT_MS, STALLED_OPEN_MESSAGE, canSaveProgress, chooseInitialProgress, hasPosition, openingLabel, planResume, waitsForLocations } from './readerResume';
import { useIsViewportAtLeast } from '@/hooks/useIsViewportAtLeast';
import { useOverlayCloseInteraction } from '@/hooks/useOverlayCloseInteraction';
import { KEYS } from '@/lib/storage-keys';
import { formatDuration } from '@/lib/format-duration';
import { blendPace, locationsLeftInChapter, minutesFor, paceFromTurn, timeLeftLabel, usablePace, WORDS_PER_LOCATION } from '@/lib/reading-pace';
import { plainSnippet } from '@/lib/book-search';
import { chapterIndexForSpine, currentChapterIndex } from './epubChapters';
import { EpubCapsule, EpubContentsCard, EpubFooter, useEpubChapters, useEpubHighlightPaint, useEpubSelection, useOpenContentsRequest } from './EpubReaderChrome';
import { EpubSearch } from './EpubSearch';
import { useBookSearch, useSearchHitMark } from './useBookSearch';

applyEpubjsPatches();

type ReaderTheme = EpubReaderTheme;
type PageNumberMode = 'source' | 'synthetic' | 'percent';
// A released drag carries the page the rest of the way off, then the new page
// slides in behind it. Kept brisk — this plays after the finger has already
// left the screen.
const PAGE_DRAG_EXIT_MS = 170;
// Floor for the shortened exit, so the swap never reads as a hard cut.
const PAGE_DRAG_EXIT_MIN_MS = 80;
const PAGE_DRAG_ENTER_MS = 170;
// Longest wait for the rendition to report the new page before the reader
// gives up and puts the page back, rather than leaving it parked off-screen.
const PAGE_DRAG_TURN_TIMEOUT_MS = 700;


interface EPUBReaderProps {
  book: Book;
  onClose: () => void;
}

// Persist typography settings in localStorage
const TYPOGRAPHY_KEY = KEYS.epubTypography;
// Whether the reader has ever chosen a column count. Until they have, columns
// follow the viewport; afterwards their choice is honoured whenever it fits.
const SPREAD_CHOSEN_KEY = KEYS.epubSpreadChosen;
function loadTypographySettings(): TypographySettings {
  try {
    const stored = localStorage.getItem(TYPOGRAPHY_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as Partial<TypographySettings>;
      return {
        ...DEFAULT_TYPOGRAPHY,
        ...parsed,
        fontFamily: normalizeEpubFontValue(parsed.fontFamily ?? DEFAULT_TYPOGRAPHY.fontFamily),
      };
    }
  } catch { /* ignore */ }
  return DEFAULT_TYPOGRAPHY;
}
function loadSpreadChosen(): boolean {
  try {
    return localStorage.getItem(SPREAD_CHOSEN_KEY) === '1';
  } catch {
    return false;
  }
}
function saveSpreadChosen() {
  try {
    localStorage.setItem(SPREAD_CHOSEN_KEY, '1');
  } catch { /* ignore */ }
}
function saveTypographySettings(settings: TypographySettings) {
  localStorage.setItem(TYPOGRAPHY_KEY, JSON.stringify(settings));
}

// We pass minSpreadWidth:1 alongside spread:'always' because epubjs
// layout.js checks `width >= _minSpreadWidth` (default 800 px) even when
// spread policy is 'always'. Setting it to 1 removes that guard entirely.
const EPUB_PAGE_TURN_GUARD_RESET_MS = 1500;
const EPUB_MIN_SIDE_MARGIN_PX = 48;
/** The floating capsule is 46 px at 16 px from the top (desktop and tablet): the text starts below it. The phone's capsule sits at the bottom. */
const EPUB_CONTENT_TOP_CLEARANCE_DESKTOP_PX = 48;
const EPUB_CONTENT_TOP_CLEARANCE_PHONE_PX = 24;
function epubTopClearance(): number {
  return typeof window !== 'undefined' && window.matchMedia?.('(min-width: 768px)').matches
    ? EPUB_CONTENT_TOP_CLEARANCE_DESKTOP_PX
    : EPUB_CONTENT_TOP_CLEARANCE_PHONE_PX;
}
const EPUB_CONTENT_BOTTOM_CLEARANCE_PX = 40;
const EPUB_RESTORE_GUARD_SCHEDULED_MS = 2000;
const EPUB_RESTORE_GUARD_DISPLAYING_MS = 1000;
const EPUB_LOCATION_BREAK_CHARS = 1600;
// A relocation within this window after a user navigation (page turn, TOC,
// seek, link) is attributed to that navigation and may move the anchor.
const EPUB_USER_NAV_WINDOW_MS = 3000;
// A spread halves the viewer, so each page has to stay readable: below roughly
// 260px a book column becomes a ribbon. Set above any folded phone cover screen
// (~430px) and well below an unfolded inner display (~830px), so a foldable
// crosses it exactly when it opens. Deliberately wider than the article
// reader's 440px gate — article columns tolerate being narrower than book pages.
const EPUB_MIN_SPREAD_VIEWPORT_PX = 560;
// Debounce for re-checking the anchor after late reflows (fonts, images).
const EPUB_ANCHOR_CHECK_DELAY_MS = 250;

interface DerivedPagePosition {
  mode: PageNumberMode;
  current: number;
  total: number;
  min: number;
  percentage: number | null;
}

function getDerivedPagePosition(
  epub: EpubBook | null,
  cfi: string,
  locationsReady: boolean,
): DerivedPagePosition {
  const pageList = bookInternals(epub)?.pageList;
  const pageLocations = pageList?.locations;

  if (pageList && Array.isArray(pageLocations) && pageLocations.length > 0 && cfi) {
    const page = pageList.pageFromCfi(cfi);
    const firstPage = Number.isFinite(pageList.firstPage) ? pageList.firstPage : 1;
    const lastPage = Number.isFinite(pageList.lastPage)
      ? pageList.lastPage
      : (Number.isFinite(pageList.totalPages) ? firstPage + pageList.totalPages : 0);

    if (Number.isFinite(page) && page >= 0 && Number.isFinite(lastPage) && lastPage > 0) {
      const safePage = Math.min(Math.max(page, firstPage), lastPage);
      const pagePercentage = pageList.percentageFromPage(safePage);
      return {
        mode: 'source',
        current: safePage,
        total: lastPage,
        min: firstPage,
        percentage: Number.isFinite(pagePercentage) ? pagePercentage : null,
      };
    }
  }

  const locationModel = bookInternals(epub)?.locations;
  if (locationsReady && locationModel && cfi) {
    const locIndex = locationModel.locationFromCfi(cfi);
    const totalLocs = locationModel.total || 0;

    if (Number.isFinite(locIndex) && totalLocs > 0) {
      const safeIndex = Math.max(0, locIndex);
      const percentage = locationModel.percentageFromLocation(safeIndex);
      return {
        mode: 'synthetic',
        current: safeIndex + 1,
        total: totalLocs + 1,
        min: 1,
        percentage: Number.isFinite(percentage) ? percentage : null,
      };
    }
  }

  return {
    mode: 'percent',
    current: 0,
    total: 0,
    min: 1,
    percentage: null,
  };
}

function getEpubVerticalPaddingCss(
  baseMarginPx: number,
  inset: 'top' | 'bottom',
  overlayClearancePx: number,
) {
  const safeAreaInset = `env(safe-area-inset-${inset}, 0px)`;
  return `max(${baseMarginPx + overlayClearancePx}px, calc(${safeAreaInset} + ${overlayClearancePx}px))`;
}

const SESSION_EPUB_CACHE_LIMIT = 4;
const RECONNECT_GRACE_MS = 2500;
const sessionEpubCache = new Map<string, Uint8Array>();

function readSessionEpub(cacheKey: string): Uint8Array | null {
  const cached = sessionEpubCache.get(cacheKey);
  if (!cached) return null;

  sessionEpubCache.delete(cacheKey);
  sessionEpubCache.set(cacheKey, cached);
  return cached.slice();
}

function writeSessionEpub(cacheKey: string, data: Uint8Array) {
  if (data.byteLength === 0) return;

  sessionEpubCache.delete(cacheKey);
  sessionEpubCache.set(cacheKey, data.slice());

  while (sessionEpubCache.size > SESSION_EPUB_CACHE_LIMIT) {
    const oldestKey = sessionEpubCache.keys().next().value;
    if (!oldestKey) break;
    sessionEpubCache.delete(oldestKey);
  }
}

/** Work that is not needed for the first page: after the next paint, when the browser is idle (a timeout keeps it from starving). */
function whenIdle(work: () => void, timeoutMs = 2500) {
  const run = () => (typeof requestIdleCallback === 'function' ? requestIdleCallback(work, { timeout: timeoutMs }) : window.setTimeout(work, 300));
  requestAnimationFrame(() => requestAnimationFrame(run));
}

/** The Aa card is 340 px wide at 16 px from the right edge. */
const READING_PANEL_PUSH_PX = 356;

/** How long opening a book waits for the server's saved position when this device already has one. A later answer still reaches the "another device is further ahead" prompt (useRemoteProgressSync). */
const REMOTE_POSITION_WAIT_MS = 100;

function waitForReconnect(timeoutMs: number): Promise<boolean> {
  if (typeof window === 'undefined') {
    return Promise.resolve(true);
  }

  if (navigator.onLine || useConnectivityStore.getState().isOnline) {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    let settled = false;
    let timeoutId = 0;

    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('online', handleOnline);
      window.clearTimeout(timeoutId);
      resolve(value);
    };

    const handleOnline = () => finish(true);

    window.addEventListener('online', handleOnline, { once: true });
    timeoutId = window.setTimeout(() => {
      finish(navigator.onLine || useConnectivityStore.getState().isOnline);
    }, timeoutMs);
  });
}

/** The words at the start of a page, for a bookmark's list entry. */
function pageSnippet(range: Range | null | undefined): string {
  const node = range?.startContainer;
  if (!range || !node) return '';
  const flat = (text: string) => text.replace(/\s+/g, ' ').trim();
  const own = flat((node.textContent ?? '').slice(range.startOffset));
  if (own.length >= 60) return plainSnippet(own);
  const block = node.parentElement?.closest('p, li, blockquote, h1, h2, h3, div') ?? node.parentElement;
  return plainSnippet(flat(block?.textContent ?? own));
}

export function EPUBReader({ book, onClose }: EPUBReaderProps) {
  const sessionCacheKey = `book:${book.id}`;
  const viewerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const epubRef = useRef<EpubBook | null>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const progressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const locationsReadyRef = useRef(false);
  const isAnimatingRef = useRef(false); // held false now that taps turn at once; the drag code still reads it
  const nextAttemptInProgressRef = useRef(false);
  const prevAttemptInProgressRef = useRef(false);
  const currentBookDataRef = useRef<Uint8Array | null>(null);
  const restoreFrameRef = useRef<number | null>(null);
  // Seeded from storage so a chosen column count survives reopening the book;
  // otherwise the auto-fit effect below overwrote it on every mount.
  const manualSpreadPreferenceRef = useRef(loadSpreadChosen());
  const userNavAtRef = useRef(0);
  const anchorCheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restoreGuardRef = useRef<{
    phase: 'idle' | 'scheduled' | 'displaying';
    sequence: number;
    timeoutId: ReturnType<typeof setTimeout> | null;
  }>({ phase: 'idle', sequence: 0, timeoutId: null });

  // Actions (stable references — won't cause re-renders)
  const updateProgress = useBooksStore(s => s.updateProgress);
  const syncProgress = useBooksStore(s => s.syncProgress);
  const highlights = useBooksStore(s => s.highlights);

  // Snapshot initial progress at mount — read once, not reactive,
  // so page-turn updateProgress() calls don't trigger component re-renders
  const [initialProgress] = useState(() => {
    const store = useBooksStore.getState();
    const cached = store.progressCache[book.id];
    return {
      cfi: cached?.cfi || store.currentCfi || '',
      percentage: cached?.percentage || store.currentPercentage || 0,
      chapter: cached?.chapter || store.currentChapter || '',
      updated_at: cached?.updated_at || null,
    };
  });
  const lastKnownCfiRef = useRef(initialProgress.cfi);
  // The CFI of the block that starts the page after the Reading settings card re-flowed the pages (see keepPlace.ts).
  const heldPlaceRef = useRef<string | null>(null);
  // False while a saved percentage waits for locations (planResume 'percentage'): the start page shown meanwhile is not saved.
  const positionRestoredRef = useRef(true);
  const pendingResumePercentageRef = useRef<number | null>(null);

  // --- Core state ---
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Retry after a stalled or failed open: a new value runs the open again; the flag says the first page was shown (the stall timer stops caring).
  const [openAttempt, setOpenAttempt] = useState(0);
  const firstPageShownRef = useRef(false);
  const [chapter, setChapter] = useState(initialProgress.chapter);
  const [percentage, setPercentage] = useState(initialProgress.percentage);
  const [showControls, setShowControls] = useState(() => !useSettingsStore.getState().einkMode);
  const showControlsRef = useRef(showControls);
  useEffect(() => { showControlsRef.current = showControls; }, [showControls]);
  const headerRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!showControls || !el) return;
    const measure = () => setHeaderHeight(el.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [showControls]);

  // --- Spread mode ---
  // The spread the reader has asked for, which outlives a fold.
  const [isSpreadView, setIsSpreadView] = useState(() => (
    loadSpreadChosen() && loadTypographySettings().columnCount === 2
  ));

  // --- TOC ---
  const [showToc, setShowToc] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [tocItems, setTocItems] = useState<Array<{ label: string; href: string }>>([]);

  // --- Theme: follows app-level theme setting ---
  const appTheme = useSettingsStore(s => s.theme);
  const einkMode = useSettingsStore(s => s.einkMode);
  const epubLightTheme = useSettingsStore(s => s.epubLightTheme);
  const epubDarkTheme = useSettingsStore(s => s.epubDarkTheme);
  const setEpubLightTheme = useSettingsStore(s => s.setEpubLightTheme);
  const setEpubDarkTheme = useSettingsStore(s => s.setEpubDarkTheme);
  const recentOfflineBooksLimit = useSettingsStore(s => s.recentOfflineBooksLimit);
  const readerToolbarHideDelay = useSettingsStore(s => s.readerToolbarHideDelay);
  const offlineRegistry = useOfflineRegistry();
  /**
   * Whether a spread fits at all, independent of whether one is wanted.
   *
   * minSpreadWidth is pinned to 1 to defeat epubjs's own 800px guard, so this
   * is the only thing standing between a narrow screen and a two-column layout.
   *
   * Width, not orientation. Width subsumes it — turning a phone to landscape
   * makes it wide enough and turning it back does not — while orientation
   * cannot see a fold: a book-style foldable is taller than it is wide in both
   * states, so it reads as portrait either way.
   *
   * Measured against the window rather than the viewer div, which shrinks by
   * ~52px when the toolbar is visible. On near-square screens that flipped
   * eligibility every time the toolbar auto-hid, triggering the spread/theme
   * effects and activating the restore guard — silently discarding page-turn
   * progress for the duration of every guard window.
   */
  const spreadFitsViewport = useIsViewportAtLeast(EPUB_MIN_SPREAD_VIEWPORT_PX);
  const widePanelRoom = useIsViewportAtLeast(READING_PANEL_PUSH_PX + 760);

  // Track OS preference so 'system' mode responds to changes
  const [systemIsDark, setSystemIsDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches
  );
  useEffect(() => {
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemIsDark(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  const resolvedAppIsDark = appTheme === 'dark' || (appTheme === 'system' && systemIsDark);
  const readerTheme: ReaderTheme = einkMode
    ? (resolvedAppIsDark ? 'eink-dark' : 'eink')
    : (resolvedAppIsDark ? epubDarkTheme : epubLightTheme);
  const isReaderDark = getEpubReaderTheme(readerTheme).isDark;
  // The panel edits the scheme for whichever app mode is active right now.
  const handleColorSchemeChange = useCallback((theme: EpubReaderTheme) => {
    if (resolvedAppIsDark) setEpubDarkTheme(theme);
    else setEpubLightTheme(theme);
  }, [resolvedAppIsDark, setEpubDarkTheme, setEpubLightTheme]);

  // --- Typography ---
  const [showTypography, setShowTypography] = useState(false);
  const [typography, setTypography] = useState<TypographySettings>(loadTypographySettings);

  // A different book starts with the chrome as the mode wants it (adjusted during render rather than in an effect).
  const [chromeBookId, setChromeBookId] = useState(book.id);
  if (chromeBookId !== book.id) {
    setChromeBookId(book.id);
    setShowControls(!useSettingsStore.getState().einkMode);
    setShowToc(false);
    setShowTypography(false);
  }

  // --- Auto-hide toolbar ---
  const [controlsTick, setControlsTick] = useState(0);

  useAutoHideControls(showControls, setShowControls, showToc || showSearch || showTypography || isLoading, readerToolbarHideDelay * 1000);

  // --- Progress tracking for remote sync ---
  const chapterRef = useRef(initialProgress.chapter);
  const progressPercentageRef = useRef(initialProgress.percentage);
  const [maxPercentage, setMaxPercentage] = useState(initialProgress.percentage);
  const [locationsReady, setLocationsReady] = useState(false);
  const [pageRangeStartOverall, setPageRangeStartOverall] = useState(1);
  const [pageNumberMode, setPageNumberMode] = useState<PageNumberMode>('percent');

  const clearRestoreGuard = useCallback((sequence?: number) => {
    const guard = restoreGuardRef.current;
    if (sequence != null && guard.sequence !== sequence) return;

    if (guard.timeoutId != null) {
      clearTimeout(guard.timeoutId);
    }

    restoreGuardRef.current = {
      phase: 'idle',
      sequence: guard.sequence,
      timeoutId: null,
    };
  }, []);

  const setRestoreGuardPhase = useCallback((sequence: number, phase: 'scheduled' | 'displaying', timeoutMs: number) => {
    const guard = restoreGuardRef.current;
    if (guard.timeoutId != null) {
      clearTimeout(guard.timeoutId);
    }

    restoreGuardRef.current = {
      phase,
      sequence,
      timeoutId: setTimeout(() => {
        clearRestoreGuard(sequence);
      }, timeoutMs),
    };
  }, [clearRestoreGuard]);

  const queueRestoreToCfi = useCallback((cfi?: string | null) => {
    const rendition = renditionRef.current;
    const targetCfi = cfi ?? lastKnownCfiRef.current;
    if (!rendition || !targetCfi) return;

    const restoreSequence = restoreGuardRef.current.sequence + 1;
    setRestoreGuardPhase(restoreSequence, 'scheduled', EPUB_RESTORE_GUARD_SCHEDULED_MS);

    if (restoreFrameRef.current != null) {
      cancelAnimationFrame(restoreFrameRef.current);
      restoreFrameRef.current = null;
    }

    restoreFrameRef.current = requestAnimationFrame(() => {
      restoreFrameRef.current = requestAnimationFrame(() => {
        restoreFrameRef.current = null;
        if (renditionRef.current !== rendition) {
          clearRestoreGuard(restoreSequence);
          return;
        }

        setRestoreGuardPhase(restoreSequence, 'displaying', EPUB_RESTORE_GUARD_DISPLAYING_MS);
        rendition.display(targetCfi).catch(() => {
          clearRestoreGuard(restoreSequence);
        });
      });
    });
  }, [clearRestoreGuard, setRestoreGuardPhase]);

  // lastKnownCfiRef is the reading-position anchor. Only relocations caused by
  // user navigation may move it; relocations caused by layout (initial display,
  // window resize, font/image reflow, spread/typography changes) must not,
  // otherwise every re-layout re-saves the start of a *different* page and the
  // position ratchets backwards (a page start is always <= the anchor).
  const markUserNavigation = useCallback(() => {
    userNavAtRef.current = performance.now();
  }, []);

  const isUserNavigationPending = useCallback(() => (
    userNavAtRef.current > 0 && performance.now() - userNavAtRef.current < EPUB_USER_NAV_WINDOW_MS
  ), []);

  // Re-display the anchor if a late reflow (web fonts swapping in, images
  // loading, resize) moved it off-screen. epubjs positions the view once and
  // never re-seeks, so without this the reader silently shows an earlier page.
  const ensureAnchorVisible = useCallback(() => {
    const rendition = renditionRef.current;
    const anchor = lastKnownCfiRef.current;
    if (!rendition || !anchor) return;
    if (restoreGuardRef.current.phase !== 'idle' || isUserNavigationPending()) return;

    try {
      const location = renditionInternals(rendition)?.currentLocation?.();
      const start = location?.start?.cfi;
      const end = location?.end?.cfi;
      if (!start || !end) return;

      const cfi = new EpubCFI();
      const anchorVisible = cfi.compare(anchor, start) >= 0 && cfi.compare(anchor, end) <= 0;
      if (!anchorVisible) {
        queueRestoreToCfi(anchor);
      }
    } catch {
      // Unparseable CFI — leave the view alone.
    }
  }, [isUserNavigationPending, queueRestoreToCfi]);

  const scheduleAnchorCheck = useCallback(() => {
    if (anchorCheckTimerRef.current) clearTimeout(anchorCheckTimerRef.current);
    anchorCheckTimerRef.current = setTimeout(() => {
      anchorCheckTimerRef.current = null;
      ensureAnchorVisible();
    }, EPUB_ANCHOR_CHECK_DELAY_MS);
  }, [ensureAnchorVisible]);
  const scheduleAnchorCheckRef = useRef(scheduleAnchorCheck);
  useLayoutEffect(() => { scheduleAnchorCheckRef.current = scheduleAnchorCheck; });
  const markUserNavigationRef = useRef(markUserNavigation);
  useLayoutEffect(() => { markUserNavigationRef.current = markUserNavigation; });

  const handleCloseInteraction = useOverlayCloseInteraction(onClose);

  // --- Offline save state ---
  const offlineItem = useMemo(
    () => offlineRegistry.find((item) => item.type === 'book' && item.id === String(book.id)) ?? null,
    [offlineRegistry, book.id],
  );
  const offlineRetention = offlineItem?.retention ?? (offlineItem ? 'manual' : null);
  const isPinnedOffline = offlineRetention === 'manual';
  const isAutoCachedOffline = offlineRetention === 'recent';
  const [isSavingOffline, setIsSavingOffline] = useState(false);

  // --- Cross-device progress sync ---
  const fetchBookRemoteProgress = useCallback(async () => {
    try {
      const remote = await api.getBookProgress(book.id);
      if (remote.percentage <= 0) return null;
      // A position saved as a percentage only gets its CFI from this book's locations (ready: the sync waits for them).
      const remoteCfi = remote.cfi || (locationsReadyRef.current ? epubRef.current?.locations.cfiFromPercentage(remote.percentage) : '');
      if (!remoteCfi) return null;
      // Same CFI = same position — skip to avoid false "another device" prompts
      // caused by percentage rounding differences across location generations
      if (remoteCfi === lastKnownCfiRef.current) return null;
      return {
        value: remote.percentage,
        label: `${Math.round(remote.percentage * 100)}%`,
        cfi: remoteCfi,
      };
    } catch {
      return null;
    }
  }, [book.id]);

  useEffect(() => {
    if (!manualSpreadPreferenceRef.current) {
      const cols: 1 | 2 = spreadFitsViewport ? 2 : 1;
      setIsSpreadView(spreadFitsViewport);
      // Only create a new object when columnCount actually changes — a new reference
      // with the same value would trigger the theme effect and fire queueRestoreToCfi.
      setTypography(prev => prev.columnCount === cols ? prev : { ...prev, columnCount: cols });
    }
  }, [spreadFitsViewport]);

  const remoteSync = useRemoteProgressSync({
    enabled: !isLoading && locationsReady,
    fetchRemoteProgress: fetchBookRemoteProgress,
    localMaxPosition: maxPercentage,
    threshold: 0.02,
    pollInterval: 10_000,
  });

  const handleAcceptRemotePosition = useCallback(() => {
    if (remoteSync.remotePosition?.cfi && renditionRef.current) {
      lastKnownCfiRef.current = remoteSync.remotePosition.cfi;
      markUserNavigation();
      renditionRef.current.display(remoteSync.remotePosition.cfi).catch(() => {});
    }
    remoteSync.acceptRemotePosition();
  }, [markUserNavigation, remoteSync]);

  // --- Page info ---
  const [currentPageOverall, setCurrentPageOverall] = useState(0);
  const [totalPagesOverall, setTotalPagesOverall] = useState(0);

  // --- Reading pace: measured from this device's page turns, 250 wpm until there is one ---
  const [pace, setPace] = useState<number | null>(() => {
    const stored = Number(localStorage.getItem(KEYS.epubPace));
    return Number.isFinite(stored) && stored > 0 ? stored : null;
  });
  const lastTurnRef = useRef<{ page: number; at: number } | null>(null);
  // The page on screen (first and last CFI), for the bookmark ribbon and the B key.
  const [pageRange, setPageRange] = useState<{ start: string; end: string } | null>(null);

  const applyDerivedPagePosition = useCallback((pagePosition: DerivedPagePosition) => {
    setPageNumberMode(pagePosition.mode);
    setPageRangeStartOverall(pagePosition.min);

    if (pagePosition.current > 0 && pagePosition.total > 0) {
      setCurrentPageOverall(pagePosition.current);
      setTotalPagesOverall(pagePosition.total);

      return;
    }

    setCurrentPageOverall(0);
    setTotalPagesOverall(0);
  }, []);

  // --- Zoom (1x for EPUB — shared gestures need this) ---
  const [scale, setScale] = useState(1);

  // --- Navigation state for shared hooks ---
  const canGoNext = totalPagesOverall > 0
    ? currentPageOverall + 1 < totalPagesOverall
    : percentage < 1;
  const canGoPrev = totalPagesOverall > 0
    ? currentPageOverall > pageRangeStartOverall
    : percentage > 0;

  const pageNumberModeLabel = useMemo(() => {
    switch (pageNumberMode) {
      case 'source':
        return "The book's page numbers";
      case 'synthetic':
        return 'Counted from the text';
      default:
        return 'Percentage only';
    }
  }, [pageNumberMode]);

  const pageNumberModeDescription = useMemo(() => {
    switch (pageNumberMode) {
      case 'source':
        return 'The book carries its own page numbers.';
      case 'synthetic':
        return 'This book has no page list of its own, so pages are counted from its text.';
      default:
        return 'Pages are counted once the book is indexed; until then the bar shows a percentage.';
    }
  }, [pageNumberMode]);

  // === Shared Hooks ===

  const { triggerPageEnter, getPageStyle } = useReaderAnimation({ disabled: einkMode });
  const triggerPageEnterRef = useRef(triggerPageEnter);
  useLayoutEffect(() => { triggerPageEnterRef.current = triggerPageEnter; });

  const runRenditionPageTurn = useCallback(
    (attemptRef: { current: boolean }, action: (() => Promise<unknown>) | null) => {
      if (!action || attemptRef.current) return false;

      attemptRef.current = true;
      markUserNavigation();
      let cleared = false;
      const clearAttempt = () => {
        if (cleared) return;
        cleared = true;
        attemptRef.current = false;
      };

      const resetTimer = window.setTimeout(clearAttempt, EPUB_PAGE_TURN_GUARD_RESET_MS);
      void Promise.resolve()
        .then(action)
        .catch(() => {})
        .finally(() => {
          window.clearTimeout(resetTimer);
          clearAttempt();
        });

      return true;
    },
    [markUserNavigation],
  );

  // One turn path for keys, taps and the arrows: the page changes on the input itself (about 60 ms) and the
  // new page fades in. There is no exit slide first: waiting for one makes a tap feel slow. The swipe has its own live drag
  // (useReaderGestures).
  const nextPageInstant = useCallback(() => {
    const rendition = renditionRef.current;
    if (!rendition || !canGoNext || nextAttemptInProgressRef.current) return;
    runRenditionPageTurn(nextAttemptInProgressRef, () => rendition.next());
  }, [canGoNext, runRenditionPageTurn]);

  const prevPageInstant = useCallback(() => {
    const rendition = renditionRef.current;
    if (!rendition || !canGoPrev || prevAttemptInProgressRef.current) return;
    runRenditionPageTurn(prevAttemptInProgressRef, () => rendition.prev());
  }, [canGoPrev, runRenditionPageTurn]);

  const nextPage = nextPageInstant;
  const prevPage = prevPageInstant;

  // Refs to keep callbacks fresh for iframe event handlers
  const nextPageRef = useRef(nextPage);
  useLayoutEffect(() => { nextPageRef.current = nextPage; });
  const prevPageRef = useRef(prevPage);
  useLayoutEffect(() => { prevPageRef.current = prevPage; });
  const nextPageInstantRef = useRef(nextPageInstant);
  useLayoutEffect(() => { nextPageInstantRef.current = nextPageInstant; });
  const prevPageInstantRef = useRef(prevPageInstant);
  useLayoutEffect(() => { prevPageInstantRef.current = prevPageInstant; });
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => { onCloseRef.current = onClose; });
  const readerThemeRef = useRef(readerTheme);
  useLayoutEffect(() => { readerThemeRef.current = readerTheme; });
  const typographyRef = useRef(typography);
  useLayoutEffect(() => { typographyRef.current = typography; });
  const einkModeRef = useRef(einkMode);
  useLayoutEffect(() => { einkModeRef.current = einkMode; });
  const canGoNextRef = useRef(canGoNext);
  useLayoutEffect(() => { canGoNextRef.current = canGoNext; });
  const canGoPrevRef = useRef(canGoPrev);
  useLayoutEffect(() => { canGoPrevRef.current = canGoPrev; });

  // ─── Follow-the-finger page drag ───────────────────────────────
  // Two ways to move the page, picked per gesture:
  //
  // - 'scroll' drags epubjs's own pagination container, which reveals the
  //   real neighbouring page. Preferred, and used for almost every turn.
  // - 'translate' slides the whole page surface over the page colour. Used
  //   where there is no neighbour to reveal — the first/last page of a
  //   chapter, single-page chapters, and RTL books.
  //
  // Neither mode reads layout per move: the scroll bounds and the translate
  // clamp are both measured once, when the gesture claims the page.
  //
  // Either way the writes go straight to the DOM rather than through state:
  // a swipe produces a touchmove per frame, and this component is far too
  // heavy to re-render at that rate.
  type PageDragMode = 'none' | 'scroll' | 'translate';
  const pageDragModeRef = useRef<PageDragMode>('none');
  const scrollDragRef = useRef<{
    container: HTMLElement;
    startLeft: number;
    maxLeft: number;
    delta: number;
  } | null>(null);
  const scrollDragRafRef = useRef<number | null>(null);
  /** Translate-mode clamp, measured once per gesture rather than per move. */
  const translateLimitRef = useRef(0);
  const pageSurfaceRef = useRef<HTMLDivElement>(null);
  const pageDragSettleTimerRef = useRef<number | null>(null);
  const pageDragExitTimerRef = useRef<number | null>(null);
  const pageDragEnterTimerRef = useRef<number | null>(null);
  const pageDragTurnTimeoutRef = useRef<number | null>(null);
  /** Set while the page is held off-screen waiting for the new content. */
  const pageDragEnterPendingRef = useRef(false);
  /**
   * How far the content has moved from where this gesture started.
   *
   * Touch coordinates arrive from inside the epub iframe, so they are measured
   * against the iframe's own viewport — which both drag modes move. Holding a
   * finger still therefore makes `clientX` drift by exactly `-offset`, and
   * feeding that back in oscillated the page every frame. Handlers add this
   * back to recover the finger's true travel. See `stableTouchX`.
   */
  const pageDragAppliedRef = useRef(0);

  /**
   * Move the page surface. Written synchronously from the touch handler, not
   * batched into a frame callback: a transform-only change is composited, so
   * deferring buys nothing and costs a frame of lag behind the finger. The
   * article reader writes its scrollLeft the same way, which is why the two
   * now track identically.
   */
  const writePageDrag = useCallback((offset: number) => {
    const el = pageSurfaceRef.current;
    if (!el) return;
    pageDragAppliedRef.current = offset;
    // Only the transform changes per move; rewriting the same transition on
    // every frame just dirties style for nothing.
    if (el.style.transition !== 'none') el.style.transition = 'none';
    el.style.transform = `translateX(${offset}px)`;
  }, []);

  /**
   * epubjs's pagination container, when it can serve a peek.
   *
   * With `flow: 'paginated'` the whole chapter is laid out as CSS columns
   * inside one iframe, and a page turn is just
   * `container.scrollLeft += layout.delta` — so the neighbouring pages are
   * already rendered, merely scrolled out of view. Scrolling the container
   * ourselves reveals them. epubjs listens to that same container's scroll
   * event and reports the new location 20ms after the motion stops, so it
   * keeps its own position without being told anything.
   */
  const getScrollPeekTarget = useCallback(() => {
    const manager = renditionInternals(renditionRef.current)?.manager;
    const container = manager?.container as HTMLElement | undefined;
    const delta = manager?.layout?.delta as number | undefined;
    if (!manager || !container || !delta || delta <= 0) return null;
    // epubjs scrolls RTL books with negative offsets; leave those to the
    // translate path rather than reimplementing its sign handling.
    if (manager.settings?.direction === 'rtl') return null;
    const maxLeft = container.scrollWidth - container.clientWidth;
    // A chapter that fits on one page has no neighbour to reveal.
    if (maxLeft <= 1) return null;
    return { container, startLeft: container.scrollLeft, maxLeft, delta };
  }, []);

  /** Ease the pagination container to an exact offset. */
  const animateContainerScroll = useCallback((
    container: HTMLElement,
    target: number,
    durationMs: number,
    onDone: () => void,
  ) => {
    if (scrollDragRafRef.current !== null) {
      cancelAnimationFrame(scrollDragRafRef.current);
      scrollDragRafRef.current = null;
    }
    const from = container.scrollLeft;
    const distance = target - from;
    if (Math.abs(distance) < 1) {
      container.scrollLeft = target;
      onDone();
      return;
    }
    const startedAt = performance.now();
    const step = (now: number) => {
      const progress = Math.min((now - startedAt) / durationMs, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      container.scrollLeft = from + distance * eased;
      // Restamp every frame. epubjs reports a location 20ms after scrolling
      // stops, and a single dropped frame opens a longer gap than that, so it
      // reports mid-animation — while the previous page is still the visible
      // start. The relocated handler consumes the user-navigation flag on that
      // intermediate report, which left the final one unflagged, the reading
      // anchor stuck on the previous page, and any later restore jumping back
      // to it. Restamping keeps every report in this animation flagged.
      markUserNavigationRef.current();
      if (progress < 1) {
        scrollDragRafRef.current = requestAnimationFrame(step);
        return;
      }
      container.scrollLeft = target;
      scrollDragRafRef.current = null;
      onDone();
    };
    scrollDragRafRef.current = requestAnimationFrame(step);
  }, []);

  /**
   * Claim the page for a drag, choosing how it will move. Returns false when
   * the reader will not drag at all — on E-ink, which cannot repaint fast
   * enough to follow a finger, or while a previous turn is still playing out.
   */
  const beginPageDrag = useCallback(() => {
    if (einkModeRef.current || isAnimatingRef.current) return false;
    // A previously released drag is still playing out its turn. Let it finish
    // rather than measure a new gesture against a surface that is mid-animation
    // — the offset would move under the gesture, exactly the feedback the
    // iframe coordinates already have to be corrected for.
    if (
      pageDragExitTimerRef.current !== null
      || pageDragEnterTimerRef.current !== null
      || pageDragEnterPendingRef.current
    ) return false;

    const peek = getScrollPeekTarget();
    if (peek) {
      scrollDragRef.current = peek;
      pageDragModeRef.current = 'scroll';
      return true;
    }
    const el = pageSurfaceRef.current;
    if (!el) return false;
    // Reading a viewport width can flush layout, so take it once here
    // instead of on every move.
    translateLimitRef.current = el.clientWidth || window.innerWidth;
    pageDragModeRef.current = 'translate';
    return true;
  }, [getScrollPeekTarget]);

  /**
   * Track the pointer. Returns false when the reader will not drag, so callers
   * can fall back to a discrete turn.
   */
  const setPageDrag = useCallback((dx: number) => {
    if (pageDragModeRef.current === 'none' && !beginPageDrag()) return false;

    if (pageDragModeRef.current === 'scroll') {
      const drag = scrollDragRef.current;
      if (!drag) return false;
      // epubjs reports a location 20ms after scrolling stops, so pausing
      // mid-drag lands one at a half-turned position. Keep the user-navigation
      // window alive for the whole gesture so the anchor-restore watchdog reads
      // that as deliberate rather than drift and pulls the reader back a page.
      markUserNavigationRef.current();
      // The real neighbouring page comes with it. The ends stop hard: there
      // is nothing beyond this chapter in the container to scroll into.
      const next = Math.max(0, Math.min(drag.maxLeft, drag.startLeft - dx));
      drag.container.scrollLeft = next;
      // Scrolling right by N moves the content left by N, which is what the
      // touch coordinates have to be corrected by.
      pageDragAppliedRef.current = drag.startLeft - next;
      return true;
    }

    const el = pageSurfaceRef.current;
    if (!el) return false;
    // 1:1 with the pointer, trailing the page colour in behind it. This mode
    // only runs where there is no neighbouring page to reveal, so there is
    // nothing better to show in the gutter.
    // Past the first/last page there is nothing to turn to, so the page resists.
    const atEdge = (dx > 0 && !canGoPrevRef.current) || (dx < 0 && !canGoNextRef.current);
    const offset = atEdge ? dx * SWIPE_FOLLOW_EDGE_DAMPING : dx;
    // Never travel more than one page away. A finger rarely gets that far, but a
    // trackpad flick's momentum tail keeps accumulating after the fingers lift
    // and would otherwise sling the page off into blank space before committing.
    const limit = translateLimitRef.current;
    writePageDrag(Math.max(-limit, Math.min(limit, offset)));
    return true;
  }, [beginPageDrag, writePageDrag]);

  /** Strip the live transform, handing the element back to React. */
  const clearPageDrag = useCallback(() => {
    if (pageDragSettleTimerRef.current !== null) {
      clearTimeout(pageDragSettleTimerRef.current);
      pageDragSettleTimerRef.current = null;
    }
    pageDragEnterPendingRef.current = false;
    pageDragAppliedRef.current = 0;
    const el = pageSurfaceRef.current;
    if (!el) return;
    el.style.transform = '';
    el.style.transition = '';
  }, []);

  /** Ease the page back to rest after a drag that did not turn it. */
  const settlePageDrag = useCallback(() => {
    if (pageDragModeRef.current === 'scroll') {
      const drag = scrollDragRef.current;
      pageDragModeRef.current = 'none';
      scrollDragRef.current = null;
      if (!drag) return;
      animateContainerScroll(drag.container, drag.startLeft, SWIPE_SETTLE_MS, () => {
        pageDragAppliedRef.current = 0;
      });
      return;
    }
    pageDragModeRef.current = 'none';
    const el = pageSurfaceRef.current;
    if (!el) { clearPageDrag(); return; }
    pageDragAppliedRef.current = 0;
    el.style.transition = `transform ${SWIPE_SETTLE_MS}ms ease-out`;
    el.style.transform = 'translateX(0px)';
    if (pageDragSettleTimerRef.current !== null) clearTimeout(pageDragSettleTimerRef.current);
    // Hand the element back to React only once it is at rest — stripping the
    // inline styles any earlier would cut the animation short.
    pageDragSettleTimerRef.current = window.setTimeout(() => {
      pageDragSettleTimerRef.current = null;
      const current = pageSurfaceRef.current;
      if (!current) return;
      current.style.transform = '';
      current.style.transition = '';
    }, SWIPE_SETTLE_MS);
  }, [animateContainerScroll, clearPageDrag]);

  const clearPageDragTimers = useCallback(() => {
    if (scrollDragRafRef.current !== null) {
      cancelAnimationFrame(scrollDragRafRef.current);
      scrollDragRafRef.current = null;
    }
    for (const ref of [pageDragSettleTimerRef, pageDragExitTimerRef, pageDragEnterTimerRef, pageDragTurnTimeoutRef]) {
      if (ref.current !== null) {
        clearTimeout(ref.current);
        ref.current = null;
      }
    }
  }, []);

  /**
   * Reveal the page once the rendition has painted the content a released
   * drag turned to, sliding it in from the edge the old page left towards.
   * Driven from the rendition's own relocated hook, so the page is only
   * un-parked when there is something new to show.
   */
  const enterPageAfterDragTurn = useCallback(() => {
    if (!pageDragEnterPendingRef.current) return;
    pageDragEnterPendingRef.current = false;
    if (pageDragTurnTimeoutRef.current !== null) {
      clearTimeout(pageDragTurnTimeoutRef.current);
      pageDragTurnTimeoutRef.current = null;
    }
    const el = pageSurfaceRef.current;
    if (!el) return;

    // The outgoing page left towards one edge, so the new one comes from the
    // other: start it there with no transition, then animate it home.
    const from = -pageDragAppliedRef.current;
    el.style.transition = 'none';
    el.style.transform = `translateX(${from}px)`;
    pageDragAppliedRef.current = from;

    requestAnimationFrame(() => {
      const sliding = pageSurfaceRef.current;
      if (!sliding) return;
      sliding.style.transition = `transform ${PAGE_DRAG_ENTER_MS}ms ease-out`;
      sliding.style.transform = 'translateX(0px)';
      pageDragAppliedRef.current = 0;
      pageDragEnterTimerRef.current = window.setTimeout(() => {
        pageDragEnterTimerRef.current = null;
        const done = pageSurfaceRef.current;
        if (!done) return;
        done.style.transform = '';
        done.style.transition = '';
      }, PAGE_DRAG_ENTER_MS);
    });
  }, []);

  const enterPageAfterDragTurnRef = useRef(enterPageAfterDragTurn);
  useLayoutEffect(() => { enterPageAfterDragTurnRef.current = enterPageAfterDragTurn; });

  /**
   * Release a drag that turns the page: carry the page the rest of the way
   * off from wherever the finger left it, then swap the content and slide the
   * new page in behind it.
   *
   * This runs its own animation and uses the *instant* page turn rather than
   * animatePageTurn. That animation slides from a fixed -25%, so React would
   * write that transform over the live one and haul the page backwards to
   * reach it — and because React applies style properties in key order it
   * writes the transform before the transition, making even that jump cut
   * rather than animate.
   */
  const releasePageDragWithTurn = useCallback((direction: 1 | -1) => {
    if (pageDragModeRef.current === 'scroll') {
      const drag = scrollDragRef.current;
      pageDragModeRef.current = 'none';
      scrollDragRef.current = null;
      if (!drag) return;

      // Is the page being turned to inside this chapter's own columns?
      const hasNeighbour = direction === 1
        ? drag.startLeft + drag.delta <= drag.maxLeft + 1
        : drag.startLeft >= drag.delta - 1;

      if (!hasNeighbour) {
        // Next chapter: not in the container, so epubjs has to load it. The
        // drag could not have moved in this direction, so there is nothing to
        // unwind first.
        pageDragAppliedRef.current = 0;
        (direction === 1 ? nextPageRef.current : prevPageRef.current)();
        return;
      }

      // Claim the coming relocation as user navigation, or the anchor-restore
      // watchdog treats it as drift and pulls the reader back a page.
      markUserNavigationRef.current();

      const target = drag.startLeft + direction * drag.delta;
      const remaining = Math.abs(target - drag.container.scrollLeft);
      const scrollMs = Math.max(
        PAGE_DRAG_EXIT_MIN_MS,
        Math.round(PAGE_DRAG_EXIT_MS * Math.min(1, remaining / Math.max(drag.delta, 1))),
      );
      animateContainerScroll(drag.container, target, scrollMs, () => {
        pageDragAppliedRef.current = 0;
      });
      return;
    }

    pageDragModeRef.current = 'none';
    const el = pageSurfaceRef.current;
    const canTurn = direction === 1 ? canGoNextRef.current : canGoPrevRef.current;
    const turn = direction === 1 ? nextPageInstantRef.current : prevPageInstantRef.current;

    // Nothing to turn to, or no surface to animate: just rest the page.
    if (!el || !canTurn || einkModeRef.current) {
      if (canTurn) turn();
      settlePageDrag();
      return;
    }

    clearPageDragTimers();

    const width = el.clientWidth || window.innerWidth;
    const exitTo = direction === 1 ? -width : width;
    // Time the exit to the distance still to cover, so a page already dragged
    // most of the way off finishes at once instead of crawling the last few
    // pixels for as long as a full-width slide.
    const remaining = Math.abs(exitTo - pageDragAppliedRef.current);
    const exitMs = Math.max(
      PAGE_DRAG_EXIT_MIN_MS,
      Math.round(PAGE_DRAG_EXIT_MS * Math.min(1, remaining / Math.max(width, 1))),
    );

    el.style.transition = `transform ${exitMs}ms ease-out`;
    el.style.transform = `translateX(${exitTo}px)`;
    pageDragAppliedRef.current = exitTo;

    pageDragExitTimerRef.current = window.setTimeout(() => {
      pageDragExitTimerRef.current = null;
      // Hold the page off-screen across the swap so the outgoing content
      // never flashes back through the middle.
      pageDragEnterPendingRef.current = true;
      turn();
      pageDragTurnTimeoutRef.current = window.setTimeout(() => {
        pageDragTurnTimeoutRef.current = null;
        if (!pageDragEnterPendingRef.current) return;
        pageDragEnterPendingRef.current = false;
        settlePageDrag();
      }, PAGE_DRAG_TURN_TIMEOUT_MS);
    }, exitMs);
  }, [animateContainerScroll, clearPageDragTimers, settlePageDrag]);

  useEffect(() => () => {
    if (scrollDragRafRef.current !== null) cancelAnimationFrame(scrollDragRafRef.current);
    for (const ref of [pageDragSettleTimerRef, pageDragExitTimerRef, pageDragEnterTimerRef, pageDragTurnTimeoutRef]) {
      if (ref.current !== null) clearTimeout(ref.current);
    }
  }, []);

  const setPageDragRef = useRef(setPageDrag);
  useLayoutEffect(() => { setPageDragRef.current = setPageDrag; });
  const releasePageDragWithTurnRef = useRef(releasePageDragWithTurn);
  useLayoutEffect(() => { releasePageDragWithTurnRef.current = releasePageDragWithTurn; });
  const settlePageDragRef = useRef(settlePageDrag);
  useLayoutEffect(() => { settlePageDragRef.current = settlePageDrag; });

  // Guard to prevent double-toggle when touch tap fires followed by synthesized click
  const touchTapRef = useRef(false);

  // Shared controls toggle used by both the gesture hook and the iframe handlers
  const toggleControlsRef = useRef<() => void>(() => {});
  const toggleControls = useCallback(() => {
    const nextShowing = !showControlsRef.current;
    if (!nextShowing) {
      setShowControls(false);
      setShowToc(false);
      setShowSearch(false);
      setShowTypography(false);
    } else {
      setShowControls(true);
      setShowToc(false);
      setShowSearch(false);
      setShowTypography(false);
    }
  }, []);
  useLayoutEffect(() => { toggleControlsRef.current = toggleControls; });

  const gestures = useReaderGestures(
    { nextPage, prevPage, canGoNext, canGoPrev, onToggleControls: toggleControls },
    {
      scale,
      setScale,
      enableZoom: false, // EPUB handles text scaling via typography panel
      enableClickZones: false, // tap zones are handled inside the iframe document
    },
  );

  const keyboardCallbacks = useMemo(() => ({
    nextPage: nextPageInstant,
    prevPage: prevPageInstant,
    onClose,
  }), [nextPageInstant, prevPageInstant, onClose]);

  useReaderKeyboard(keyboardCallbacks);

  // === EPUB initialization ===

  useEffect(() => {
    if (!viewerRef.current) return;
    let cancelled = false;
    firstPageShownRef.current = false;
    // Resolves once the first page is on screen: the book's locations (page numbers, time left) are prepared after it, in idle time.
    let firstPageShown: () => void = () => {};
    const afterFirstPage = new Promise<void>((resolve) => { firstPageShown = resolve; });
    // A book that never shows its first page (a damaged file) ends in a plain error with Retry, not a spinner for ever.
    const stallTimer = window.setTimeout(() => {
      if (cancelled || firstPageShownRef.current) return;
      setLoadError(STALLED_OPEN_MESSAGE);
      setIsLoading(false);
    }, OPEN_TIMEOUT_MS);

    const init = async () => {
      try {
        const remoteProgressPromise = navigator.onLine
          ? api.getBookProgress(book.id).catch(() => null)
          : Promise.resolve(null);

        const sessionBook = readSessionEpub(sessionCacheKey);
        const cacheKey = `/offline/books/${book.id}`;

        let arrayBuffer: ArrayBuffer;
        if (sessionBook) {
          arrayBuffer = sessionBook.slice().buffer;
        } else {
          const cached = await getCachedBlob(cacheKey);
          if (cached) {
            arrayBuffer = await cached.arrayBuffer();
          } else {
            const hasConnection = await waitForReconnect(RECONNECT_GRACE_MS);
            if (cancelled) return;

            if (!hasConnection) {
              setLoadError('This book is not available offline. Save it first from the library.');
              setIsLoading(false);
              return;
            }

          const bookUrl = api.getBookFileUrl(book.id);
          const response = await api.authedFetch(bookUrl);
          if (!response.ok) throw new Error(`Failed to load book: ${response.status}`);
          arrayBuffer = await response.arrayBuffer();
          }
        }
        if (cancelled) return;

        const bookData = new Uint8Array(arrayBuffer.slice(0));
        currentBookDataRef.current = bookData;
        writeSessionEpub(sessionCacheKey, bookData);

        // The device copy is refreshed once the first page is up: it writes the whole book and its cover.
        if (recentOfflineBooksLimit > 0) {
          whenIdle(() => {
            if (cancelled) return;
            void (async () => {
              const authHeader = api.isAuthenticated() ? await api.getFreshAuthHeader() : undefined;
              await saveBookOfflineData(
                book.id,
                book.title,
                bookData,
                api.getBookCoverUrl(book.id),
                book.author,
                { retention: 'recent', maxRecentItems: recentOfflineBooksLimit, coverAuthHeader: authHeader },
              );
            })().catch((err) => {
              console.error('[epub-reader] Recent offline cache failed:', err);
            });
          }, 5000);
        }

        const epub = ePub(arrayBuffer);
        epubRef.current = epub;

        // Read latest store progress (may include server data fetched by openReader)
        const storeProgress = useBooksStore.getState().progressCache[book.id] ?? null;
        const localProg = storeProgress ?? initialProgress;
        // This device's own position opens the book; the server's is waited for only briefly (a book with no local position needs it).
        const remoteProgress = hasPosition(localProg)
          ? await Promise.race([remoteProgressPromise, new Promise<null>((resolve) => window.setTimeout(() => resolve(null), REMOTE_POSITION_WAIT_MS))])
          : await remoteProgressPromise;
        const plan = planResume(chooseInitialProgress(localProg, remoteProgress));
        // A highlight opened from the Commonplace starts there instead of where the reading stopped.
        const jumpCfi = useBooksStore.getState().consumeJump(book.id);
        const initialCfi = jumpCfi || (plan.kind === 'cfi' ? plan.cfi : '');
        const initialPercentage = plan.kind === 'start' ? 0 : plan.percentage;
        const initialChapter = plan.kind === 'start' ? '' : plan.chapter;
        pendingResumePercentageRef.current = plan.kind === 'percentage' && !jumpCfi ? plan.percentage : null;
        positionRestoredRef.current = plan.kind !== 'percentage' || !!jumpCfi;

        lastKnownCfiRef.current = initialCfi;
        progressPercentageRef.current = initialPercentage;
        setPercentage(initialPercentage);
        setMaxPercentage(prev => Math.max(prev, initialPercentage));
        setChapter(initialChapter);
        chapterRef.current = initialChapter;

        // Determine initial spread based on viewport
        const viewerEl = viewerRef.current;
        if (!viewerEl) return;

        // isSpreadView may not have caught up with the auto decision on the
        // first render, so fall back to eligibility until it has.
        // Until the reader has chosen, columns follow the viewport; isSpreadView
        // may not have caught that up on the very first render.
        const wantSpread = (manualSpreadPreferenceRef.current ? isSpreadView : true)
          && spreadFitsViewport;
        const renderOptions: EpubRenderOptions = {
          width: '100%',
          height: '100%',
          spread: wantSpread ? 'always' : 'none',
          // minSpreadWidth:1 overrides epubjs's default 800 px guard in layout.js
          // (`if (this._spread && width >= this._minSpreadWidth)`) so 'always'
          // actually produces two columns on any viewport width.
          minSpreadWidth: wantSpread ? 1 : 800,
          flow: 'paginated',
          // A book's own scripts never run: the sandbox keeps allow-same-origin only, so the reader (the parent) still
          // reaches the page for taps, swipes, selection and themes, but nothing in the book can run in the app's origin.
          allowScriptedContent: false,
          // Side margin is implemented as the column gap: epubjs pads every
          // page by gap/2 on both sides (body padding can't do per-page margins).
          gap: getEpubColumnGap(typography),
        };
        const rendition = epub.renderTo(viewerEl, renderOptions);
        renditionRef.current = rendition;

        // Apply theme & typography
        applyThemeAndTypography(rendition, readerTheme, typography);

        // Display at saved CFI or start
        if (initialCfi) {
          rendition.display(initialCfi).catch(() => {
            // Saved CFI is unusable — drop it as the anchor so the first
            // relocation from the fallback display becomes the new anchor.
            lastKnownCfiRef.current = '';
            return rendition.display();
          });
        } else if (!waitsForLocations(plan)) {
          rendition.display();
        }
        // A percentage-only position waits for the book's locations (cached after the first open) and is displayed
        // there, so the cover never flashes up first; the loading line below names the place meanwhile.

        // Track location changes
        rendition.on('relocated', (location: EpubLocation) => {
          if (cancelled) return;
          firstPageShownRef.current = true;
          firstPageShown();
          setIsLoading(false);

          // Run the enter-phase fade-in only after the new page has been painted. Without this the page stays parked at
          // `enter-right`/`enter-left` (opacity 0), leaving the reader blank after
          // each animated page turn.
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              triggerPageEnterRef.current();
              // A released drag parks the page off-screen until this point,
              // then slides the freshly painted page in.
              enterPageAfterDragTurnRef.current();
            });
          });

          const isUserNavigation = isUserNavigationPending();
          if (isUserNavigation) {
            userNavAtRef.current = 0;
            heldPlaceRef.current = null;
          }

          // A user page turn that lands while a layout restore is scheduled or
          // in flight wins over the restore — otherwise the turn is dropped and
          // the pending restore jumps back to the old anchor.
          if (isUserNavigation && restoreGuardRef.current.phase !== 'idle') {
            if (restoreFrameRef.current != null) {
              cancelAnimationFrame(restoreFrameRef.current);
              restoreFrameRef.current = null;
            }
            clearRestoreGuard();
          }

          const restoreGuard = restoreGuardRef.current;
          const shouldSkipProgressPersistence = !canSaveProgress(positionRestoredRef.current, restoreGuard.phase !== 'idle');
          const visibleStartCfi = location?.start?.cfi || '';
          if (
            !shouldSkipProgressPersistence
            && visibleStartCfi
            && (isUserNavigation || !lastKnownCfiRef.current)
          ) {
            lastKnownCfiRef.current = visibleStartCfi;
          }

          const effectiveCfi = lastKnownCfiRef.current || visibleStartCfi;
          const pagePosition = getDerivedPagePosition(epub, effectiveCfi, locationsReadyRef.current);
          applyDerivedPagePosition(pagePosition);

          const pct = pagePosition.percentage;
          if (locationsReadyRef.current && pct != null && positionRestoredRef.current) {
            progressPercentageRef.current = pct;
            setPercentage(pct);
            setMaxPercentage(prev => Math.max(prev, pct));
          }

          // The page on screen, for the bookmark ribbon.
          if (location.start?.cfi && location.end?.cfi) setPageRange({ start: location.start.cfi, end: location.end.cfi });

          // Chapter name — use href from current location for accurate matching
          let resolvedChapter = chapterRef.current;
          if (location.start?.href) {
            const locHref = location.start.href.split('#')[0];
            const navItem = epub.navigation?.toc?.find(
              (item) => {
                const itemHref = item.href?.split('#')[0];
                return itemHref === locHref || locHref?.endsWith(itemHref);
              },
            );
            if (navItem) {
              resolvedChapter = navItem.label?.trim() || '';
              chapterRef.current = resolvedChapter;
              setChapter(resolvedChapter);
            }
          }

          if (restoreGuard.phase === 'displaying') {
            clearRestoreGuard(restoreGuard.sequence);
          }

          // Layout-driven relocation (initial display, epubjs' own re-display
          // on window resize): make sure the anchor is actually on screen.
          if (!shouldSkipProgressPersistence && !isUserNavigation) {
            scheduleAnchorCheckRef.current();
          }

          // Persist the CFI immediately so reopen/sleep restore the exact spot
          // even before location generation finishes. Percentage sync still waits
          // for locations so we don't regress it to zero during startup.
          if (!shouldSkipProgressPersistence && effectiveCfi) {
            updateProgress(
              book.id,
              effectiveCfi,
              locationsReadyRef.current && pct != null ? pct : progressPercentageRef.current,
              resolvedChapter,
            );
          }

          // Server sync stays gated on locations because remote comparisons are
          // percentage-based and would be noisy until locations are generated.
          if (!shouldSkipProgressPersistence && locationsReadyRef.current) {
            if (progressTimerRef.current) clearTimeout(progressTimerRef.current);
            progressTimerRef.current = setTimeout(() => {
              syncProgress(book.id).catch(() => {});
            }, 1500);
          }
        });

        // document inside the content hook below. We don't use
        // rendition.on('click') / rendition.on('keydown') because
        // epubjs's event forwarding chain doesn't fire in Safari
        // (sandboxed iframes without allow-scripts suppress mouse events).

        // Attach swipe, tap, and wheel gesture handlers to epub iframe content.
        // Touch events inside the iframe don't propagate to the outer React
        // container, so we must handle them directly on the iframe document.
        // This is critical for iPad/touch devices where all interactions happen
        // inside the epub iframe.

        // Shared wheel state across all iframes (spread mode has two iframes;
        // separate cooldowns per-iframe would allow double page turns on one swipe).
        // Accumulated in finger-travel units (negative = towards the next page),
        // so the touch and trackpad paths share the same commit thresholds.
        let sharedWheelAccX = 0;
        let sharedWheelStart = 0;
        let sharedWheelTimer: ReturnType<typeof setTimeout> | null = null;
        let sharedWheelCooldown = false;

        const resetSharedWheel = () => {
          sharedWheelAccX = 0;
          sharedWheelStart = 0;
        };

        /** (Re)arm the quiet period that stands in for a trackpad release. */
        const armSharedWheelEnd = (onEnd: () => void) => {
          if (sharedWheelTimer) clearTimeout(sharedWheelTimer);
          sharedWheelTimer = setTimeout(() => {
            sharedWheelTimer = null;
            onEnd();
          }, WHEEL_GESTURE_END_MS);
        };

        /**
         * Ignore the rest of this gesture. Re-armed on every event, so a
         * momentum tail is swallowed however long it runs — a fixed cooldown
         * gets outlasted and lets one flick turn a second page.
         */
        const holdSharedWheelUntilQuiet = () => {
          sharedWheelCooldown = true;
          resetSharedWheel();
          armSharedWheelEnd(() => {
            sharedWheelCooldown = false;
            resetSharedWheel();
          });
        };

        rendition.hooks.content.register((contents: Contents) => {
          const doc = contents.document;
          if (!doc) return;

          applyThemeAndTypographyToDocument(doc, readerThemeRef.current, typographyRef.current);
          // A plate caption without its plate would start a page alone.
          hidePicturelessFigures(doc);

          // Late reflows (web fonts swapping in, images decoding) shift text
          // after epubjs has positioned the page. Re-check the anchor once they
          // settle. 'resize' comes from epubjs' ResizeObserver, 'expand' from
          // its image-load listener; fonts.ready covers same-size font swaps.
          const scheduleCheck = () => scheduleAnchorCheckRef.current();
          contentsEvents(contents).on?.('resize', scheduleCheck);
          contentsEvents(contents).on?.('expand', scheduleCheck);
          doc.fonts?.ready.then(scheduleCheck).catch(() => {});
          // In-book links navigate via epubjs' own handler; treat as user navigation.
          contentsEvents(contents).on?.('linkClicked', () => markUserNavigationRef.current());

          // Prevent default browser gestures on the iframe content.
          // Use 'manipulation' (not 'none') — Safari suppresses all touch
          // events inside iframes when touch-action is 'none', breaking
          // swipe and tap handling entirely. 'manipulation' disables
          // double-tap-zoom and pinch while preserving touch event delivery.
          // We rely on preventDefault() in our touchmove handler to block
          // Safari's back/forward navigation on horizontal swipes.
          const docEl = doc.documentElement;
          if (docEl) docEl.style.touchAction = 'manipulation';
          if (doc.body) doc.body.style.touchAction = 'manipulation';

          let startX = 0, startY = 0, startTime = 0;
          let touchMoved = false;
          let dragFollowing = false;

          /**
           * Horizontal position of a touch, with the drag transform cancelled out.
           *
           * `clientX` is relative to the iframe viewport, which the drag
           * transform moves, so a motionless finger appears to slide back by
           * exactly the offset we just applied — feeding that straight back in
           * oscillated the page every frame. Adding the offset back returns a
           * position that does not depend on it. Both the gesture start and
           * every sample go through here, so a touch landing while the page is
           * still off-centre measures from the same frame as the rest.
           */
          const stableTouchX = (touch: Touch) => touch.clientX + pageDragAppliedRef.current;

          doc.addEventListener('touchstart', (e: TouchEvent) => {
            if (e.touches.length === 1) {
              startX = stableTouchX(e.touches[0]);
              startY = e.touches[0].clientY;
              startTime = Date.now();
              touchMoved = false;
              dragFollowing = false;
              // Releases clear this themselves; resetting here keeps a gesture
              // that never got a touchend from handing stale scroll bounds to
              // the next one.
              pageDragModeRef.current = 'none';
            }
          }, { passive: true });

          // Prevent default on horizontal moves to stop Safari from
          // hijacking swipes for its own back/forward navigation
          doc.addEventListener('touchmove', (e: TouchEvent) => {
            if (e.touches.length !== 1) return;
            const dx = stableTouchX(e.touches[0]) - startX;
            const dy = e.touches[0].clientY - startY;
            const absDx = Math.abs(dx);
            const absDy = Math.abs(dy);
            if (absDx > 5 || absDy > 5) touchMoved = true;
            if (absDx > absDy && absDx > 10) {
              e.preventDefault();
              // The page follows the finger; nothing commits until release.
              if (setPageDragRef.current(dx)) dragFollowing = true;
            }
          }, { passive: false });

          doc.addEventListener('touchend', (e: TouchEvent) => {
            const touch = e.changedTouches[0];
            if (!touch) {
              // No touch to judge the gesture by, so don't leave the page held
              // off-centre waiting for a release that already happened.
              if (dragFollowing) {
                dragFollowing = false;
                settlePageDragRef.current();
              }
              return;
            }
            const dx = stableTouchX(touch) - startX;
            const dy = touch.clientY - startY;
            const dt = Date.now() - startTime;
            const absDx = Math.abs(dx);
            const absDy = Math.abs(dy);

            // Tap detection: minimal movement + short duration
            if (!touchMoved && absDx < 10 && absDy < 10 && dt < 500) {
              touchTapRef.current = true;
              setTimeout(() => { touchTapRef.current = false; }, 400);

              // Convert iframe-local clientX to outer-document X so that tap zones
              // are based on the FULL SCREEN position (critical in spread mode where
              // each iframe starts at a non-zero left offset in the outer document).
              const iframeEl = doc.defaultView?.frameElement as HTMLElement | null;
              const iframeLeft = iframeEl ? iframeEl.getBoundingClientRect().left : 0;
              const outerX = touch.clientX + iframeLeft;
              const action = getTapZoneAction(outerX, { left: 0, width: window.innerWidth });

              if (action === 'prev') prevPageRef.current();
              else if (action === 'next') nextPageRef.current();
              else toggleControlsRef.current();
              return;
            }

            // Swipe detection. A drag the page actually followed is judged
            // without the duration cap — it was visibly tracked the whole way.
            const wasFollowing = dragFollowing;
            dragFollowing = false;
            const commit = isHorizontalSwipe(dx, dy) && (wasFollowing
              ? shouldCommitFollowSwipe(dx, dt)
              : shouldCommitSwipe(dx, dt));

            if (!commit) {
              if (wasFollowing) settlePageDragRef.current();
              return;
            }

            if (wasFollowing) {
              releasePageDragWithTurnRef.current(dx < 0 ? 1 : -1);
            } else if (dx < 0) {
              nextPageRef.current();
            } else {
              prevPageRef.current();
            }
          });

          // The OS taking over (e.g. a system edge gesture) is not a release,
          // so the page falls back rather than turning.
          doc.addEventListener('touchcancel', () => {
            if (!dragFollowing) return;
            dragFollowing = false;
            settlePageDragRef.current();
          });

          // Forward trackpad/mouse wheel events for gesture handling (page turns).
          // Uses shared state (sharedWheelAccX/Cooldown) so spread mode's two
          // iframes cannot each independently trigger a page turn on one gesture.
          doc.addEventListener('wheel', (e: WheelEvent) => {
            if (e.ctrlKey || e.metaKey) return;
            if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 0.8 || Math.abs(e.deltaX) <= 2) return;
            e.preventDefault();

            // Still swallowing the tail of a gesture that already turned.
            if (sharedWheelCooldown) {
              holdSharedWheelUntilQuiet();
              return;
            }

            if (sharedWheelStart === 0) sharedWheelStart = performance.now();
            // deltaX is positive scrolling right, which advances the page.
            // Negate it so it reads as finger travel, like the touch path.
            sharedWheelAccX -= e.deltaX;

            // The accumulated-distance rule below is only for readers that
            // cannot show a live drag at all. Reaching it because a drag is
            // merely busy would let one gesture commit twice: once on release
            // and again the moment the accumulator crossed the threshold.
            if (!einkModeRef.current) {
              if (!setPageDragRef.current(sharedWheelAccX)) {
                // The previous turn is still playing out.
                holdSharedWheelUntilQuiet();
                return;
              }

              // A trackpad has no touch-end, so the page settles once events
              // stop arriving — that quiet period is the release.
              armSharedWheelEnd(() => {
                const dx = sharedWheelAccX;
                const duration = performance.now() - sharedWheelStart;
                resetSharedWheel();
                if (!shouldCommitFollowSwipe(dx, duration)) {
                  settlePageDragRef.current();
                  return;
                }
                releasePageDragWithTurnRef.current(dx < 0 ? 1 : -1);
                holdSharedWheelUntilQuiet();
              });
              return;
            }

            // E-ink: no live preview, so turn on accumulated distance instead.
            armSharedWheelEnd(resetSharedWheel);
            const threshold = 150;
            if (sharedWheelAccX < -threshold) {
              nextPageRef.current();
              holdSharedWheelUntilQuiet();
            } else if (sharedWheelAccX > threshold) {
              prevPageRef.current();
              holdSharedWheelUntilQuiet();
            }
          }, { passive: false });

          // Direct click handler on iframe document. Registered in capture
          // phase so it fires before epubjs's own listener. This replaces
          // rendition.on('click') which doesn't fire in Safari due to
          // sandboxed-iframe mouse-event suppression.
          let lastClickTurn: { action: 'prev' | 'next'; at: number } | null = null;
          doc.addEventListener('click', (e: MouseEvent) => {
            if (touchTapRef.current) return;
            // A drag that selected words ends in a click too: it must not turn the page (on the left page that would take the selection away).
            if (doc.defaultView?.getSelection()?.toString().trim()) {
              // A double click on a word is two clicks: the first one turned the page already, so the second takes that turn back and the word
              // being looked up stays where it is (the Look up card would otherwise explain a word that is no longer in view).
              const turned = lastClickTurn;
              lastClickTurn = null;
              if (e.detail >= 2 && turned && Date.now() - turned.at < 700) {
                if (turned.action === 'prev') nextPageRef.current();
                else prevPageRef.current();
              }
              return;
            }

            // Convert iframe-local clientX to outer-document X so that tap zones
            // are based on the FULL SCREEN position (critical in spread mode).
            const iframeEl = doc.defaultView?.frameElement as HTMLElement | null;
            const iframeLeft = iframeEl ? iframeEl.getBoundingClientRect().left : 0;
            const outerX = e.clientX + iframeLeft;
            const action = getTapZoneAction(outerX, { left: 0, width: window.innerWidth });

            lastClickTurn = action === 'toggle' ? null : { action, at: Date.now() };
            if (action === 'prev') prevPageRef.current();
            else if (action === 'next') nextPageRef.current();
            else toggleControlsRef.current();
          }, true);

          // Handle navigation keys directly inside the iframe.
          doc.addEventListener('keydown', (e: KeyboardEvent) => {
            const isPrevPageKey = e.key === 'ArrowLeft'
              || e.key === 'ArrowUp'
              || e.key === 'PageUp';
            const isNextPageKey = e.key === 'ArrowRight'
              || e.key === 'ArrowDown'
              || e.key === 'PageDown'
              || e.key === ' ';
            const isCloseKey = e.key === 'Escape';

            if (isPrevPageKey || isNextPageKey || isCloseKey) {
              e.preventDefault();
              e.stopPropagation();

              if (isPrevPageKey) {
                prevPageInstantRef.current();
              } else if (isNextPageKey) {
                nextPageInstantRef.current();
              } else {
                onCloseRef.current();
              }

              return;
            }

            window.dispatchEvent(new KeyboardEvent('keydown', {
              key: e.key,
              code: e.code,
              ctrlKey: e.ctrlKey,
              metaKey: e.metaKey,
              shiftKey: e.shiftKey,
              bubbles: true,
              cancelable: true,
            }));
          }, true);
        });

        // Load TOC
        epub.loaded.navigation.then((nav) => {
          setTocItems(
            nav.toc.map((item) => ({
              label: item.label?.trim() || 'Untitled',
              href: item.href,
            })),
          );
        });

        // Generate locations for page numbers & percentages, but reuse a
        // persisted map when the same EPUB revision has already been indexed.
        epub.ready.then(async () => {
          let usedCachedLocations = false;
          // A saved percentage needs them before it can show a page; any other open draws its page first and indexes after.
          if (pendingResumePercentageRef.current == null) {
            await afterFirstPage;
            await new Promise<void>((resolve) => whenIdle(resolve, 1500));
            if (cancelled) return;
          }
          const cachedLocations = await readCachedEpubLocations(book, EPUB_LOCATION_BREAK_CHARS);

          if (cachedLocations) {
            try {
              epub.locations.load(cachedLocations);
              usedCachedLocations = true;
            } catch {
              await deleteCachedEpubLocations(book.id);
            }
          }

          if (!usedCachedLocations) {
            await epub.locations.generate(EPUB_LOCATION_BREAK_CHARS);
            await writeCachedEpubLocations(book, EPUB_LOCATION_BREAK_CHARS, epub.locations.save());
          }

          if (cancelled) return;

          locationsReadyRef.current = true;
          setLocationsReady(true);

          // A saved percentage without a CFI: its place exists now. Jump there; the relocation that follows saves it.
          const resumePercentage = pendingResumePercentageRef.current;
          if (resumePercentage != null) {
            pendingResumePercentageRef.current = null;
            positionRestoredRef.current = true;
            const resumeCfi = epub.locations.cfiFromPercentage(resumePercentage);
            if (resumeCfi) {
              lastKnownCfiRef.current = resumeCfi;
              renditionRef.current?.display(resumeCfi).catch(() => renditionRef.current?.display());
              return;
            }
            renditionRef.current?.display();
          }

          const currentCfi = lastKnownCfiRef.current;
          const pagePosition = getDerivedPagePosition(epub, currentCfi, true);
          applyDerivedPagePosition(pagePosition);

          if (currentCfi && pagePosition.percentage != null) {
            progressPercentageRef.current = pagePosition.percentage;
            setPercentage(pagePosition.percentage);
            setMaxPercentage(prev => Math.max(prev, pagePosition.percentage ?? prev));
            updateProgress(book.id, currentCfi, pagePosition.percentage, chapterRef.current);
          } else if (!currentCfi) {
            setPageNumberMode('percent');
          }
        }).catch((error) => {
          if (cancelled) return;
          // No locations, so no way to the saved percentage: save from here on (until a real percentage is known,
          // saves fall back to progressPercentageRef, which still holds the saved one).
          if (pendingResumePercentageRef.current != null) renditionRef.current?.display();
          pendingResumePercentageRef.current = null;
          positionRestoredRef.current = true;
          console.error('[epub] Failed to prepare locations:', error);
        });

        // Apply saved highlights
        epub.ready.then(() => {
          for (const hl of highlights) {
            try {
              rendition.annotations.add(
                'highlight', hl.cfi_range, {}, undefined, 'hl',
                { fill: hl.color || 'rgba(255, 223, 0, 0.3)', 'fill-opacity': '0.3', 'mix-blend-mode': 'multiply' },
              );
            } catch { /* ignore invalid CFI ranges */ }
          }
        });
      } catch (err) {
        if (!cancelled) {
          console.error('[epub] Failed to load book:', err);
          setLoadError((err instanceof Error && err.message) || 'Failed to load book');
          setIsLoading(false);
        }
      }
    };

    init();

    return () => {
      cancelled = true;
      window.clearTimeout(stallTimer);
      if (progressTimerRef.current) clearTimeout(progressTimerRef.current);
      if (anchorCheckTimerRef.current) clearTimeout(anchorCheckTimerRef.current);
      userNavAtRef.current = 0;
      if (restoreFrameRef.current != null) cancelAnimationFrame(restoreFrameRef.current);
      clearRestoreGuard();
      syncProgress(book.id).catch(() => {});
      if (epubRef.current) epubRef.current.destroy();
      epubRef.current = null;
      renditionRef.current = null;
      locationsReadyRef.current = false;
      setLocationsReady(false);
      setPageNumberMode('percent');
      setPageRangeStartOverall(1);
      currentBookDataRef.current = null;
    };
  }, [applyDerivedPagePosition, book.id, openAttempt]); // eslint-disable-line react-hooks/exhaustive-deps -- the book is opened once per id; the other values are read through refs and stable callbacks

  // === Update spread mode ===
  // Keyed on the effective spread, so folding to a narrow screen re-lays the
  // book out in one column and unfolding restores the two the reader asked for,
  // without either touching the stored preference.
  const effectiveSpreadView = isSpreadView && spreadFitsViewport;
  useEffect(() => {
    if (renditionRef.current) {
      // Second arg overrides minSpreadWidth so the 800 px guard is bypassed.
      renditionInternals(renditionRef.current)?.spread(effectiveSpreadView ? 'always' : 'none', effectiveSpreadView ? 1 : 800);
      queueRestoreToCfi();
    }
  }, [effectiveSpreadView, queueRestoreToCfi]);

  // === Update theme/typography when settings change ===
  useEffect(() => {
    if (renditionRef.current) {
      const rendition = renditionRef.current;
      applyThemeAndTypography(rendition, readerTheme, typography);
      queueRestoreToCfi();
    }
  }, [readerTheme, typography, queueRestoreToCfi]);

  // === Save typography to localStorage ===
  useEffect(() => {
    saveTypographySettings(typography);
  }, [typography]);

  // === Auto-hide toolbar: after the delay the reader chose in Settings (0 never hides) ===
  useEffect(() => {
    if (!showControls || showToc || showSearch || showTypography || readerToolbarHideDelay <= 0) return;
    const timer = setTimeout(() => {
      setShowControls(false);
    }, readerToolbarHideDelay * 1000);
    return () => clearTimeout(timer);
  }, [showControls, showToc, showSearch, showTypography, controlsTick, readerToolbarHideDelay]);

  // === TOC navigation ===
  const scrollCurrentTocItemIntoView = useCallback((el: HTMLButtonElement | null) => {
    el?.scrollIntoView({ block: 'center' });
  }, []);
  const goToTocItem = useCallback((href: string) => {
    markUserNavigation();
    renditionRef.current?.display(href);
    setShowToc(false);
  }, [markUserNavigation]);

  // When the user changes columnCount in the typography panel, sync to spread view
  const handleTypographyChange = useCallback((newSettings: TypographySettings) => {
    if (newSettings.columnCount !== typography.columnCount) {
      manualSpreadPreferenceRef.current = true;
      saveSpreadChosen();
      setIsSpreadView(newSettings.columnCount === 2);
    }
    setTypography(newSettings);
  }, [typography.columnCount]);

  // === Handle slider position change ===
  const handlePositionChange = useCallback((pos: number) => {
    if (!epubRef.current) return;

    const pagePosition = getDerivedPagePosition(epubRef.current, lastKnownCfiRef.current, locationsReadyRef.current);
    const pageList = bookInternals(epubRef.current)?.pageList;
    const sourcePageCfi = pagePosition.mode === 'source' && pageList
      ? pageList.cfiFromPage(pos)
      : null;
    const locations = bookInternals(epubRef.current)?.locations;
    const cfi = typeof sourcePageCfi === 'string' && sourcePageCfi !== '-1'
      ? sourcePageCfi
      : (locationsReadyRef.current ? (locations?.cfiFromLocation(Math.max(0, pos - 1)) ?? null) : null);

    if (cfi) {
      markUserNavigation();
      renditionRef.current?.display(cfi);
    }
  }, [markUserNavigation]);

  // === Download EPUB ===
  const handleDownload = useCallback(async () => {
    try {
      const bookUrl = api.getBookFileUrl(book.id);
      const response = await api.authedFetch(bookUrl);
      if (!response.ok) return;
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${book.title.replace(/[^\w\s.-]/g, '-')}.epub`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('[epub-reader] Download failed:', err);
    }
  }, [book.id, book.title]);

  // === Save / remove offline ===
  const handleToggleOffline = useCallback(async () => {
    if (isPinnedOffline) {
      await removeOfflineItem(`/offline/books/${book.id}`);
      return;
    }

    if (isAutoCachedOffline) {
      await setOfflineItemRetention(`/offline/books/${book.id}`, 'manual');
      return;
    }

    setIsSavingOffline(true);
    try {
      if (currentBookDataRef.current) {
        const authHeader = api.isAuthenticated() ? await api.getFreshAuthHeader() : '';
        await saveBookOfflineData(
          book.id,
          book.title,
          currentBookDataRef.current,
          api.getBookCoverUrl(book.id),
          book.author,
          { retention: 'manual', coverAuthHeader: authHeader },
        );
      } else {
        const bookUrl = api.getBookFileUrl(book.id);
        const authHeader = api.isAuthenticated() ? await api.getFreshAuthHeader() : '';
        await saveBookOffline(book.id, book.title, bookUrl, authHeader, api.getBookCoverUrl(book.id), book.author);
      }
    } catch (err) {
      console.error('[epub-reader] Offline save failed:', err);
    } finally {
      setIsSavingOffline(false);
    }
  }, [book.id, book.title, book.author, isPinnedOffline, isAutoCachedOffline]);

  // === Computed labels ===

  // === Chrome: chapter starts, highlight painting, the selection menu, search, bookmarks (on their own listeners) ===
  const chromeTone = { dark: isReaderDark, fg: getEpubReaderTheme(readerTheme).fg };
  const chapterInfo = useEpubChapters(epubRef, locationsReady, tocItems, book.id);
  useOpenContentsRequest(!isLoading, () => setShowToc(true));
  const chapterLabelOf = useCallback(
    (cfi: string) => {
      const i = chapterInfo.chapterOf(cfi);
      return i >= 0 ? (tocItems[i]?.label ?? '') : '';
    },
    [chapterInfo, tocItems],
  );
  const selectionMenu = useEpubSelection(renditionRef, !isLoading, book.id, chromeTone, einkMode, chapterLabelOf, book.language || 'en');
  useEpubHighlightPaint(renditionRef, !isLoading, highlights, chromeTone, einkMode, selectionMenu.openHighlight);

  // Highlights made before chapters were stored get theirs once the book's chapters are known.
  const chapterTried = useRef(new Set<string>());
  useEffect(() => {
    if (chapterInfo.chapters.length === 0) return;
    for (const h of highlights) {
      if (h.chapter || chapterTried.current.has(h.id)) continue;
      chapterTried.current.add(h.id);
      const label = chapterLabelOf(h.cfi_range);
      if (label) void useBooksStore.getState().updateHighlight(book.id, h.id, { chapter: label }).catch(() => {});
    }
  }, [highlights, chapterInfo.chapters, chapterLabelOf, book.id]);

  // --- Time left: this device's pace, from forward page turns that took a plausible time ---
  useEffect(() => {
    if (currentPageOverall <= 0) return;
    const now = Date.now();
    const prev = lastTurnRef.current;
    lastTurnRef.current = { page: currentPageOverall, at: now };
    const turned = prev ? currentPageOverall - prev.page : 0;
    if (!prev || turned < 1 || turned > 2) return;
    const sample = paceFromTurn(turned * WORDS_PER_LOCATION, now - prev.at);
    if (sample != null) setPace((current) => blendPace(current, sample));
  }, [currentPageOverall]);
  useEffect(() => {
    if (pace != null) localStorage.setItem(KEYS.epubPace, String(pace));
  }, [pace]);
  const tocLabels = useMemo(() => tocItems.map((i) => i.label), [tocItems]);
  const chapterIndex = currentChapterIndex(chapterInfo.chapters, tocLabels, percentage, chapter);
  const wpm = usablePace(pace);
  const minutesLeftBook = totalPagesOverall > 0 ? minutesFor(Math.max(0, totalPagesOverall - currentPageOverall) * WORDS_PER_LOCATION, wpm) : 0;
  const chapterLocationsLeft = locationsLeftInChapter(chapterInfo.chapters.map((c) => c.page), chapterIndex, currentPageOverall, totalPagesOverall);
  const minutesLeftChapter = chapterLocationsLeft != null ? minutesFor(chapterLocationsLeft * WORDS_PER_LOCATION, wpm) : 0;

  const progressSecondaryLabel = timeLeftLabel(minutesLeftChapter, minutesLeftBook);

  // --- Search ---
  const chapterOfSpine = useCallback(
    (spine: number) => {
      const i = chapterIndexForSpine(chapterInfo.chapters, spine);
      return i >= 0 ? (tocItems[i]?.label ?? '') : '';
    },
    [chapterInfo.chapters, tocItems],
  );
  const search = useBookSearch(epubRef, chapterOfSpine);
  const hitMark = useSearchHitMark(renditionRef, einkMode);
  const [activeHit, setActiveHit] = useState(-1);
  // Enter before the first match is in: the card says so at once and the jump follows when the match arrives.
  const [wantStep, setWantStep] = useState<1 | -1 | 0>(0);
  const jumpRef = useRef(0);
  const [searchQuery, setSearchQuery] = [search.query, search.setQuery];
  const changeQuery = (value: string) => {
    jumpRef.current++;
    setWantStep(0);
    setActiveHit(-1);
    hitMark.clear();
    setSearchQuery(value);
  };
  const closeSearch = (keepMark = false) => {
    setShowSearch(false);
    if (!keepMark) {
      jumpRef.current++;
      hitMark.clear();
    }
  };
  const openSearch = () => {
    setShowToc(false);
    setShowTypography(false);
    setShowControls(true);
    setShowSearch(true);
  };
  const jumpToHit = async (index: number) => {
    const hit = search.hits[index];
    if (!hit) return;
    const mine = ++jumpRef.current;
    setActiveHit(index);
    const cfi = await search.locate(hit);
    if (!cfi || mine !== jumpRef.current) return;
    markUserNavigation();
    try {
      await renditionRef.current?.display(cfi);
    } catch {
      return;
    }
    if (mine === jumpRef.current) hitMark.show(cfi);
  };
  const stepHit = (direction: 1 | -1) => {
    const n = search.hits.length;
    if (n === 0) {
      if (search.query.trim() && search.status !== 'done') {
        setWantStep(direction);
        search.flush();
      }
      return;
    }
    void jumpToHit(activeHit < 0 ? (direction === 1 ? 0 : n - 1) : (activeHit + direction + n) % n);
  };

  useEffect(() => {
    if (wantStep === 0) return;
    const n = search.hits.length;
    if (n > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the queued Enter is answered once, when the first match is in
      setWantStep(0);
      void jumpToHit(wantStep === 1 ? 0 : n - 1);
    } else if (search.status === 'done' || search.status === 'idle') setWantStep(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- jumpToHit is rebuilt every render and reads the hits this effect watches
  }, [wantStep, search.hits.length, search.status]);

  // --- Bookmarks ---
  const bookmarks = useBooksStore((s) => s.bookmarks);
  const bookmarksHere = useMemo(() => {
    if (!pageRange) return [];
    const cfi = new EpubCFI();
    return bookmarks.filter((b) => {
      try {
        return cfi.compare(b.cfi, pageRange.start) >= 0 && cfi.compare(b.cfi, pageRange.end) <= 0;
      } catch {
        return false;
      }
    });
  }, [bookmarks, pageRange]);
  const toggleBookmark = () => {
    const store = useBooksStore.getState();
    if (bookmarksHere.length > 0) {
      for (const b of bookmarksHere) void store.deleteBookmark(book.id, b.id).catch((err) => console.error('[epub-reader] Bookmark remove failed:', err));
      return;
    }
    if (!pageRange) return;
    let snippet = '';
    try {
      snippet = pageSnippet(renditionRef.current?.getRange(pageRange.start));
    } catch {
      // a bookmark without words still marks the page
    }
    void store
      .addBookmark(book.id, { cfi: pageRange.start, chapter: chapterLabelOf(pageRange.start) || chapter, snippet })
      .catch((err) => console.error('[epub-reader] Bookmark failed:', err));
  };

  // / and Ctrl/⌘F search, B bookmarks. The page's own keys are the shared hook's; these skip text fields.
  const keysRef = useRef({ openSearch, toggleBookmark });
  useEffect(() => {
    keysRef.current = { openSearch, toggleBookmark };
  });
  useEffect(() => {
    if (isLoading) return;
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]');
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        keysRef.current.openSearch();
        return;
      }
      if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === '/') {
        // The app's own `/` opens global Search; in the reader it is this book's search.
        event.preventDefault();
        event.stopImmediatePropagation();
        keysRef.current.openSearch();
      } else if (event.key === 'b' || event.key === 'B') {
        event.preventDefault();
        keysRef.current.toggleBookmark();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isLoading]);

  // === Theme-aware background for the wrapper around the epub iframes ===
  const themeColors = useMemo(() => ({ bg: getEpubReaderTheme(readerTheme).bg }), [readerTheme]);

  // === Animation styles for the epub container ===
  const pageStyle = getPageStyle({
    scale: 1,
    panOffset: { x: 0, y: 0 },
    swipeOffset: gestures.swipeOffset,
  });
  // Popovers float just below the toolbar. Measure the toolbar instead of
  // estimating its height — the estimate drifted with safe-area insets.
  // On a wide screen the Aa card sits beside the pages, not over them: the pages area gives up its width while the card is open.
  const panelPushes = showTypography && widePanelRoom;
  const pushedBefore = useRef(false);
  useEffect(() => {
    if (pushedBefore.current === panelPushes) return;
    pushedBefore.current = panelPushes;
    // The first block on the page, found before epub.js re-lays the pages out (it still shows the old layout here),
    // kept as a CFI because the re-layout draws the chapter into a new document. The one held last time stands while
    // she has not turned a page: after a reflow epub.js's own start is only close.
    const rendition = renditionRef.current;
    const manager = renditionInternals(rendition)?.manager;
    const gap = manager?.layout?.gap ?? manager?.settings?.gap ?? 0;
    const contentsOf = () => (rendition?.getContents() ?? []) as unknown as Contents[];
    const probe = (): string | null => {
      const bounds = manager?.container?.getBoundingClientRect();
      if (!bounds) return null;
      for (const content of contentsOf()) {
        const frame = content.document.defaultView?.frameElement?.getBoundingClientRect();
        if (!frame) continue;
        const block = firstBlockAt((x, y) => content.document.elementFromPoint(x - frame.left, y - frame.top), bounds.left + gap / 2 + 12, bounds.top + 8, bounds.bottom - 8);
        if (block) return (content as unknown as { cfiFromNode(node: Node): string }).cfiFromNode(block) || null;
      }
      return null;
    };
    const held = heldPlaceRef.current ?? probe();
    // epub.js re-lays the pages out on a window resize; the container just changed width.
    const id = window.setTimeout(() => window.dispatchEvent(new Event('resize')), 30);
    // Once it has re-flowed, that block starts the left page again (opening and closing the card).
    let align: number | undefined;
    const keep = window.setTimeout(() => {
      if (!held || !rendition || renditionRef.current !== rendition) return;
      let block: HTMLElement | null = null;
      for (const content of contentsOf()) {
        try {
          const found = blockOf((content as unknown as { range(cfi: string): Range | undefined }).range(held)?.startContainer);
          if (found) { block = holdBlock(found); break; }
        } catch {
          // A position in another chapter: nothing to mark here.
        }
      }
      if (!block) return;
      heldPlaceRef.current = held;
      const marked = block;
      // The break re-flows the chapter once more; then scroll so the block starts the left page.
      align = window.setTimeout(() => {
        const frame = marked.ownerDocument.defaultView?.frameElement?.getBoundingClientRect();
        const first = marked.getClientRects()[0];
        const container = manager?.container;
        if (!frame || !first || !container) return;
        const by = scrollToLeftPage(frame.left + first.left, container.getBoundingClientRect().left + gap / 2);
        if (by !== 0) container.scrollLeft += by;
        (rendition as unknown as { reportLocation?: () => void }).reportLocation?.();
      }, 160);
    }, 260);
    return () => { window.clearTimeout(id); window.clearTimeout(keep); window.clearTimeout(align); };
  }, [panelPushes]);
  const popoverTop = `calc(max(env(safe-area-inset-top, 0px), 16px) + ${headerHeight ?? 42}px + 8px)`;

  // Taken apart here: the hook's object holds refs next to handlers, and only the refs are attached (not read) in render.
  const { containerRef: gestureContainerRef, touchHandlers: gestureTouchHandlers, handleContentClick: gestureContentClick } = gestures;
  return (
    <div
      ref={gestureContainerRef}
      className={cn(
        'fixed inset-0 z-[100] flex flex-col',
        'animate-fade-in',
      )}
      style={{ backgroundColor: themeColors.bg }}
      {...gestureTouchHandlers}
    >
      {/* ─── Capsule of controls ─── */}
      <EpubCapsule
        capRef={headerRef}
        visible={showControls && !selectionMenu.active}
        tone={chromeTone}
        title={book.title}
        chapter={chapter}
        showToc={showToc}
        onToggleToc={() => { setShowToc((p) => !p); setShowTypography(false); closeSearch(); }}
        showSearch={showSearch}
        onToggleSearch={() => (showSearch ? closeSearch() : openSearch())}
        bookmarked={bookmarksHere.length > 0}
        onToggleBookmark={toggleBookmark}
        showTypography={showTypography}
        onToggleTypography={() => { setShowTypography((p) => !p); setShowToc(false); closeSearch(); }}
        offline={{ saving: isSavingOffline, pinned: isPinnedOffline, auto: isAutoCachedOffline, onToggle: handleToggleOffline }}
        onDownload={handleDownload}
        onClose={handleCloseInteraction}
        onActivity={() => setControlsTick(t => t + 1)}
      />

      {/* ─── Contents card ─── */}
      {showToc && (
        <EpubContentsCard
          tone={chromeTone}
          book={book}
          percentage={percentage}
          minutesLeftBook={minutesLeftBook}
          items={tocItems}
          chapters={chapterInfo.chapters}
          currentLabel={chapter}
          highlights={highlights}
          chapterOf={chapterInfo.chapterOf}
          pageOf={chapterInfo.pageOf}
          bookmarks={bookmarks}
          onRemoveBookmark={(b) => void useBooksStore.getState().deleteBookmark(book.id, b.id).catch(() => {})}
          onGo={goToTocItem}
          onClose={() => setShowToc(false)}
          currentRef={scrollCurrentTocItemIntoView}
        />
      )}

      {/* ─── Search ─── */}
      {showSearch && (
        <EpubSearch
          tone={chromeTone}
          query={searchQuery}
          onQuery={changeQuery}
          hits={search.hits}
          status={search.status}
          truncated={search.truncated}
          active={activeHit}
          onPick={(i) => {
            void jumpToHit(i);
            // On a phone the sheet would cover the match it just found.
            if (window.matchMedia('(max-width: 640px)').matches) closeSearch(true);
          }}
          onStep={stepHit}
          pending={wantStep !== 0}
          onClose={() => closeSearch()}
        />
      )}

      {/* ─── Reading settings: the one card, bound to the book's own typography and page colours ─── */}
      {showTypography && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setShowTypography(false)} />
          <div className="ep-reading" style={{ top: popoverTop, ["--ep-pop-top" as string]: popoverTop }} data-testid="typography-panel">
            <ReadingCard
              variant="book"
              flow="pages"
              typography={typography}
              onChange={(patch) => handleTypographyChange({ ...typography, ...patch, preset: 'custom' })}
              page={{ value: readerTheme, choices: pageChoices({ appIsDark: resolvedAppIsDark, einkMode }), note: pageChoicesNote({ appIsDark: resolvedAppIsDark, einkMode }), onChange: handleColorSchemeChange }}
              columns={{
                resolved: typography.columnCount === 2 ? 2 : 1,
                allowAuto: false,
                maxAvailable: spreadFitsViewport ? 2 : 1,
                hint: spreadFitsViewport ? undefined : 'This screen is too narrow for two columns.',
              }}
              theme={{
                choice: themeChoice({ theme: appTheme, einkMode }, systemIsDark),
                onChoose: (choice) => useSettingsStore.setState(applyChoice(choice)),
              }}
              onReset={() => handleTypographyChange({ ...DEFAULT_TYPOGRAPHY, preset: 'original', fontFamily: 'original', textAlign: 'original' })}
              onClose={() => setShowTypography(false)}
              footer={(
                <div className="ep-pagesrc">
                  <div className="ep-pagesrc-k">Page numbers</div>
                  <div>{pageNumberModeLabel}</div>
                  <div className="ep-pagesrc-d">{pageNumberModeDescription}</div>
                </div>
              )}
            />
          </div>
        </>
      )}

      {/* ─── EPUB content area ─── */}
      <div
        ref={wrapperRef}
        className="flex-1 min-h-0 relative overflow-hidden group"
        style={panelPushes ? { marginRight: READING_PANEL_PUSH_PX } : undefined}
        onClick={gestureContentClick}
      >
        {/* Animated wrapper around the epub viewer */}
        <div ref={pageSurfaceRef} className="w-full h-full" style={pageStyle}>
          <div
            ref={viewerRef}
            className="ep-viewer w-full h-full"
            style={{
              opacity: isLoading ? 0 : 1,
              transition: einkMode ? 'none' : 'opacity 0.3s',
              touchAction: 'manipulation',
            }}
          />
        </div>



        {/* Loading */}
        {isLoading && !loadError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
            <LineIcon name="spinner" inherit size={32} className="animate-spin text-[var(--color-text-secondary)]" />
            <p className="text-sm text-[var(--color-text-secondary)]">{openingLabel(percentage)}</p>
          </div>
        )}

        {/* Error */}
        {loadError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-8">
            <p className="text-sm text-red-500" role="alert">{loadError}</p>
            <div className="flex gap-2">
              <button
                type="button"
                data-testid="open-retry"
                onClick={() => { setLoadError(null); setIsLoading(true); setOpenAttempt((n) => n + 1); }}
                className="px-4 py-2 text-sm rounded-lg bg-[var(--color-surface-tertiary)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]"
              >
                Retry
              </button>
              {book.user_id !== '' ? (
                <button
                  type="button"
                  data-testid="open-download"
                  onClick={() => { void handleDownload(); }}
                  className="px-4 py-2 text-sm rounded-lg bg-[var(--color-surface-tertiary)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]"
                >
                  Download again
                </button>
              ) : null}
            <button
              onPointerDown={handleCloseInteraction}
              onClick={handleCloseInteraction}
              className="px-4 py-2 text-sm rounded-lg bg-[var(--color-surface-tertiary)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]"
            >
              Close
            </button>
            </div>
          </div>
        )}

        {/* Shared navigation buttons */}
        {showControls && !isLoading && !loadError && (
          <ReaderNavButtons
            onPrev={prevPage}
            onNext={nextPage}
            canGoPrev={canGoPrev}
            canGoNext={canGoNext}
            variant="margin"
          />
        )}

        {/* Floating status pill — page position + reading time. Shows when controls are HIDDEN */}
        {!isLoading && (totalPagesOverall > 0 || minutesLeftBook > 0 || percentage > 0) && (
          <div
            className={cn(
              'ep-status absolute bottom-3 left-1/2 -translate-x-1/2 z-10 whitespace-nowrap',
              'flex items-center gap-1.5 px-2.5 py-1 rounded-full',
              'bg-[var(--color-surface-primary)]/70 backdrop-blur-sm',
              'border border-[var(--color-border-subtle)]',
              'text-[10px] text-[var(--color-text-tertiary)]',
              'pointer-events-none',
              'reader-overlay-surface',
            )}
            style={{
              transition: einkMode ? 'none' : 'opacity 0.3s ease, transform 0.3s ease',
              opacity: showControls ? 0 : 1,
              transform: einkMode ? 'none' : (showControls ? 'translateY(8px)' : 'translateY(0)'),
            }}
          >
            {totalPagesOverall > 0 ? (
              <span className="tabular-nums">{currentPageOverall} / {totalPagesOverall}</span>
            ) : (
              <span className="tabular-nums">{Math.round(percentage * 100)}%</span>
            )}
            {totalPagesOverall > 0 && minutesLeftBook > 0 && (
              <span className="opacity-40">·</span>
            )}
            {/* One line on the phone: the page and the chapter's time; the book's time is in Contents and Aa. */}
            {minutesLeftBook > 0 && (
              <>
                <LineIcon name="recent" inherit size={10} />
                {minutesLeftChapter > 0 && (
                  <>
                    <span>{formatDuration(minutesLeftChapter)} left in ch.</span>
                    <span className="opacity-40 max-sm:hidden">·</span>
                  </>
                )}
                <span className="max-sm:hidden">{formatDuration(minutesLeftBook)} left in book</span>
              </>
            )}
          </div>
        )}
      </div>

      {/* ─── Cross-device sync toast ─── */}
      <SyncPositionToast
        visible={remoteSync.hasRemoteUpdate}
        position={remoteSync.remotePosition}
        onAccept={handleAcceptRemotePosition}
        onDismiss={remoteSync.dismissRemotePosition}
        picture={<HandoffPicture />}
      />

      {/* ─── Progress: one line, a tick per chapter ─── */}
      <EpubFooter
        visible={showControls}
        tone={chromeTone}
        label={totalPagesOverall > 0 ? String(currentPageOverall) : `${Math.round(percentage * 100)}%`}
        current={totalPagesOverall > 0
          ? Math.min(Math.max(currentPageOverall, 1), totalPagesOverall)
          : Math.min(Math.max(Math.round(percentage * 100), 1), 100)}
        min={totalPagesOverall > 0 ? pageRangeStartOverall : 1}
        total={totalPagesOverall > 0 ? totalPagesOverall : 100}
        ticks={chapterInfo.ticks}
        rightLabel={totalPagesOverall > 0 ? progressSecondaryLabel : undefined}
        disabled={totalPagesOverall <= 0}
        onSeek={handlePositionChange}
      />

      {/* ─── Selection menu: six colours and Copy ─── */}
      {selectionMenu.node}
      {bookmarksHere.length > 0 && <div className="ep-ribbon" aria-hidden="true" data-testid="bookmark-ribbon" />}
      <LightsOut onClose={handleCloseInteraction} />
    </div>
  );
}

// ==========================================================================
// Theme + Typography application
// ==========================================================================

/**
 * Column gap for the configured side margin. In paginated mode epubjs pads
 * each page by gap/2 on both sides (inline, !important on body), so the gap
 * is the only thing that produces a per-page side margin. `undefined` lets
 * epubjs pick its automatic gap for the "Original" preset.
 */
function getEpubColumnGap(typo: TypographySettings): number | undefined {
  if (typo.preset === 'original') return undefined;
  // The page arrows (32 px, 8 px in) live in the margin, never over a letter: 48 px is the least that holds them.
  return Math.max(EPUB_MIN_SIDE_MARGIN_PX, Math.round(typo.margin)) * 2;
}

function applyEpubColumnGap(rendition: Rendition, typo: TypographySettings) {
  const gap = getEpubColumnGap(typo);
  const internals = renditionInternals(rendition);
  const manager = internals?.manager;
  if (internals?.settings) internals.settings.gap = gap;
  if (!manager?.settings || manager.settings.gap === gap) return;

  manager.settings.gap = gap;
  // Re-lay out existing views; the caller restores the reading anchor after.
  if (manager.isRendered?.()) manager.updateLayout();
}

function applyThemeAndTypography(
  rendition: Rendition,
  theme: ReaderTheme,
  typo: TypographySettings,
) {
  const isOriginal = typo.preset === 'original';
  const useOriginalFont = typo.fontFamily === 'original' || isOriginal;

  const fontFamily = useOriginalFont
    ? 'inherit'
    : getEpubFontStack(typo.fontFamily);

  const lineHeight = isOriginal ? undefined : String(typo.lineHeight);
  const textAlign = isOriginal || typo.textAlign === 'original' ? undefined : typo.textAlign;
  const hyphens = isOriginal ? undefined : typo.hyphenation ? 'auto' : 'manual';
  const vMargin = isOriginal ? 0 : typo.verticalMargin ?? 0;
  const safePaddingTop = getEpubVerticalPaddingCss(vMargin, 'top', epubTopClearance());
  const safePaddingBottom = getEpubVerticalPaddingCss(vMargin, 'bottom', EPUB_CONTENT_BOTTOM_CLEARANCE_PX);

  const bodyStyle: Record<string, string> = {};
  if (!useOriginalFont) bodyStyle['font-family'] = `${fontFamily} !important`;
  if (lineHeight) bodyStyle['line-height'] = `${lineHeight} !important`;
  if (textAlign) bodyStyle['text-align'] = `${textAlign} !important`;
  if (hyphens) bodyStyle['hyphens'] = `${hyphens} !important`;
  // Keep fixed top/bottom clearance inside the iframe so reader overlays
  // never occlude the first or last lines, even at the minimum margin setting.
  bodyStyle['box-sizing'] = 'border-box !important';
  bodyStyle['padding-top'] = `${safePaddingTop} !important`;
  bodyStyle['padding-bottom'] = `${safePaddingBottom} !important`;

  // Apply line-height and text-align to content elements too, so they
  // override element-level styles from the epub's own CSS
  const contentStyle: Record<string, string> = {};
  if (lineHeight) contentStyle['line-height'] = `${lineHeight} !important`;
  if (textAlign) contentStyle['text-align'] = `${textAlign} !important`;

  const pStyle: Record<string, string> = {};
  if (!isOriginal) {
    pStyle['margin-bottom'] = `${typo.paragraphSpacing}em !important`;
  }

  const { bg, fg, link } = getEpubReaderTheme(theme);

  // Register under a single name so select() reliably replaces the active styles.
  // Apply line-height / text-align to common content elements so they override
  // element-level styles from the epub's own CSS (body-level styles only inherit
  // and don't override direct element rules).
  rendition.themes.register('reader', {
    body: {
      'background-color': `${bg} !important`,
      color: `${fg} !important`,
      ...bodyStyle,
    },
    p: { ...pStyle, ...contentStyle },
    'div, li, blockquote, dd, dt, figcaption, td, th, section, article': contentStyle,
    // Only a real link takes the link colour: Gutenberg books leave <a id="x"/> open when read as HTML, which wrapped a whole chapter.
    'a[href]': { color: link },
    'a:not([href])': { color: 'inherit' },
    img: { 'max-width': '100%' },
  });
  rendition.themes.select('reader');

  // Direct override as backup — ensures color switch even if cached stylesheet persists
  rendition.themes.override('color', fg);
  rendition.themes.override('background-color', bg);

  if (!isOriginal) {
    rendition.themes.fontSize(`${typo.fontSize}%`);
  } else {
    rendition.themes.fontSize('100%');
  }

  applyEpubColumnGap(rendition, typo);

  for (const content of rendition.getContents() as unknown as Contents[]) {
    const doc: Document | undefined = content.document;
    if (doc) {
      applyThemeAndTypographyToDocument(doc, theme, typo);
    }
  }
}

function applyThemeAndTypographyToDocument(
  doc: Document,
  theme: ReaderTheme,
  typo: TypographySettings,
) {
  const styleId = 'lighthouse-epub-reader-style';
  const isOriginal = typo.preset === 'original';
  const useOriginalFont = typo.fontFamily === 'original' || isOriginal;
  const fontFamily = useOriginalFont ? 'inherit' : getEpubFontStack(typo.fontFamily);
  const lineHeight = isOriginal ? undefined : String(typo.lineHeight);
  const textAlign = isOriginal || typo.textAlign === 'original' ? undefined : typo.textAlign;
  const hyphens = isOriginal ? undefined : (typo.hyphenation ? 'auto' : 'manual');
  const verticalMargin = isOriginal ? 0 : typo.verticalMargin ?? 0;
  const paddingTop = getEpubVerticalPaddingCss(verticalMargin, 'top', epubTopClearance());
  const paddingBottom = getEpubVerticalPaddingCss(verticalMargin, 'bottom', EPUB_CONTENT_BOTTOM_CLEARANCE_PX);
  const paragraphSpacing = isOriginal ? undefined : `${typo.paragraphSpacing}em`;

  const { bg, fg, link } = getEpubReaderTheme(theme);

  let style = doc.getElementById(styleId) as HTMLStyleElement | null;
  if (!style) {
    style = doc.createElement('style');
    style.id = styleId;
    (doc.head ?? doc.documentElement).appendChild(style);
  }
  style.textContent = `
    ${EPUB_FONT_FACE_CSS}

    html {
      margin: 0 !important;
      padding: 0 !important;
      background: ${bg} !important;
    }

    body {
      margin: 0 !important;
      box-sizing: border-box !important;
      background: ${bg} !important;
      color: ${fg} !important;
      padding-top: ${paddingTop} !important;
      padding-bottom: ${paddingBottom} !important;
      ${!useOriginalFont ? `font-family: ${fontFamily} !important;` : ''}
      ${lineHeight ? `line-height: ${lineHeight} !important;` : ''}
      ${textAlign ? `text-align: ${textAlign} !important;` : ''}
      ${hyphens ? `hyphens: ${hyphens} !important;` : ''}
    }

    /* A cover page often wraps its picture in a block with a white or grey background of the book's own: the page colour wins. */
    body > div, body > section, body > p, body > svg, .cover, .titlepage, #cover {
      background-color: transparent !important;
    }

    p {
      ${lineHeight ? `line-height: ${lineHeight} !important;` : ''}
      ${textAlign ? `text-align: ${textAlign} !important;` : ''}
      ${paragraphSpacing ? `margin-bottom: ${paragraphSpacing} !important;` : ''}
    }

    div, li, blockquote, dd, dt, figcaption, td, th, section, article {
      ${lineHeight ? `line-height: ${lineHeight} !important;` : ''}
      ${textAlign ? `text-align: ${textAlign} !important;` : ''}
    }

    a[href] {
      color: ${link} !important;
    }

    a:not([href]) {
      color: inherit !important;
    }

    img, svg, video, table, pre, code {
      max-width: 100% !important;
      box-sizing: border-box !important;
    }
  `;

}
