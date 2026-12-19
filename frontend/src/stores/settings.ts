/**
 * Settings Store
 * Global app settings with Zustand - controls theme, view modes
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_ARTICLE_TYPOGRAPHY, normalizeArticleTypographySettings } from '@/lib/typography';
import type { TypographySettings } from '@/lib/typography';
import type { EpubReaderTheme } from '@/lib/epub-reader-themes';
import { KEYS } from '@/lib/storage-keys';
import type { Arrival } from '@/types/api';

export type Theme = 'system' | 'light' | 'dark';
/** EPUB reader colour palettes */
export type { EpubReaderTheme } from '@/lib/epub-reader-themes';

/** Layout of a list view. A stored `magazine` becomes Cards read in pages. */
export type ListLayout = 'list' | 'cards';
export type ViewMode = ListLayout;
/** Where a story opens: Beside the list (the scrolling pane reader) or Full screen (the paged reader). */
export type OpenStories = 'beside' | 'full';
/** A front page (a lead, then time groups) or a plain list: how a list is arranged (lib/arrange). Not a choice: All feeds, folders and feeds are front pages, every other list is plain (lib/view-scope). */
export type Arrange = 'front' | 'plain';
/** One view's remembered choice. */
export interface ViewChoice {
  layout: ListLayout;
  open: OpenStories;
}

/** Row height of the lists (Settings, Appearance, Density). */
export type Density = 'comfortable' | 'compact' | 'roomy';
const LIGHTS_OUT = /^\d{2}:\d{2}$/;

function normalizeDensity(density: unknown): Density {
  return density === 'compact' || density === 'roomy' ? density : 'comfortable';
}

function normalizeLayout(mode: unknown): ListLayout {
  return mode === 'cards' ? 'cards' : 'list';
}

function normalizeOpen(open: unknown): OpenStories {
  return open === 'full' ? 'full' : 'beside';
}

function normalizeViewChoice(value: unknown): ViewChoice | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  // A stored `arrange` (the removed Plain list choice) is dropped.
  return { layout: normalizeLayout(v.layout), open: normalizeOpen(v.open) };
}

/** Pre-v14 stored a bare mode per scope; Magazine read in pages, so it becomes Cards + Full screen. */
function choiceFromLegacyMode(mode: unknown): ViewChoice {
  if (mode === 'magazine') return { layout: 'cards', open: 'full' };
  return { layout: mode === 'cards' ? 'cards' : 'list', open: 'beside' };
}

function normalizeViewsByScope(value: unknown): Record<string, ViewChoice> {
  if (!value || typeof value !== 'object') return {};
  const out: Record<string, ViewChoice> = {};
  for (const [scope, choice] of Object.entries(value as Record<string, unknown>)) {
    if (scope === 'starred' || scope === 'today') continue;
    const normalized = normalizeViewChoice(choice);
    if (normalized) out[scope] = normalized;
  }
  return out;
}

/** A persisted blob of any age: its shape is unknown until the migrations have run. */
type Persisted = Record<string, unknown> & { viewsByScope: Record<string, ViewChoice>; articleTypography: NonNullable<Parameters<typeof normalizeArticleTypographySettings>[0]> };

/** v14: viewModesByScope becomes viewsByScope. The replaced keys are deleted, or persist merges them back into the state. */
function migrateViews(rest: Persisted): void {
  const legacy = rest.viewModesByScope && typeof rest.viewModesByScope === 'object' ? rest.viewModesByScope as Record<string, unknown> : {};
  const views: Record<string, ViewChoice> = { ...((rest.viewsByScope ?? {}) as Record<string, ViewChoice>) };
  for (const [scope, mode] of Object.entries(legacy)) {
    if (scope === 'starred' || scope === 'today') continue;
    // Before v11 the Home scope was always materialised as 'list'; that is not a user choice.
    if (scope === 'home' && mode === 'list') continue;
    views[scope] = choiceFromLegacyMode(mode);
  }
  rest.viewsByScope = views;
  if (rest.defaultViewMode === 'magazine') {
    rest.defaultViewMode = 'cards';
    rest.defaultOpenMode = 'full';
  }
  delete rest.viewMode;
  delete rest.viewModesByScope;
  delete rest.frontPageMarkRead;
}

interface SettingsState {
  // Appearance
  theme: Theme;
  einkMode: boolean;

  // Entry List
  /** Remembered Layout and Open stories per view (scope key from lib/view-scope). Today is never stored. */
  viewsByScope: Record<string, ViewChoice>;
  /** Views that are left on Unread only, by the same scope key: a view opens as it was left (a view not listed shows every story). */
  unreadByScope: Record<string, boolean>;
  /** Layout of views that have no choice yet (Settings, Reading; Make this the default). */
  defaultViewMode: ListLayout;
  /** Open stories of views that have no choice yet. */
  defaultOpenMode: OpenStories;
  density: Density;
  /** Read later drops a story once you finish it; off by default. */
  readLaterRemoveOnRead: boolean;
  /** Pictures-and-excerpts switch: false hides excerpts (showArticleImages hides the pictures). */
  showExcerpts: boolean;
  
  // Reading
  showArticleImages: boolean;
  articleTypography: TypographySettings;
  

  // EPUB reader
  epubLightTheme: EpubReaderTheme;   // reader palette when app is in light mode
  epubDarkTheme: EpubReaderTheme;    // reader palette when app is in dark mode

  // Article reader — kept separate from the book reader, like articleTypography,
  // so long-form articles and books can use different page colours.
  articleLightTheme: EpubReaderTheme;
  articleDarkTheme: EpubReaderTheme;


  // Offline mode — when true, only show offline-available content
  offlineMode: boolean;
  recentOfflineBooksLimit: number;

  // Behavior
  showReadingTime: boolean;    // Show estimated reading time on articles
  readerToolbarHideDelay: number; // Seconds before reader toolbars/nav buttons auto-hide (1-30); 0 = never

  // Books
  /** Books: the local time (HH:MM) at which the book reader says lights out; null is off. */
  lightsOutTime: string | null;

  // Listen and Watch
  /** How many of the first episodes of Up next are kept downloaded on this device (0 is none, at most MAX_AUTO_DOWNLOADS). */
  autoDownloadCount: number;
  /** Downloads wait for Wi-Fi. */
  downloadsWifiOnly: boolean;
  /** The speed of a show without a speed of its own (a show at 1× follows it). */
  defaultSpeed: number;
  /** Trim silence and voice boost for every show that has no choice of its own. */
  trimSilence: boolean;
  voiceBoost: boolean;
  /** What happens when Up next ends: stop, or go on with New (newest first). */
  afterUpNext: 'stop' | 'new';
  /** Where a new show's or channel's new episodes go. */
  defaultArrival: Arrival;
  /** Calm titles: videos show their title without the shouting. */
  calmTitles: boolean;
  /** Live broadcasts under Watch: an opt-in extra, off unless switched on (components/tv/LazyTv). */
  liveBroadcasts: boolean;
  /** SponsorBlock categories skipped in Watch. */
  sponsorCategories: string[];

  // Actions
  setTheme: (theme: Theme) => void;
  setEinkMode: (enabled: boolean) => void;
  /** The first change to a scope stores both fields. */
  setViewModeForScope: (scope: string, layout: ListLayout) => void;
  setOpenModeForScope: (scope: string, open: OpenStories) => void;
  setUnreadForScope: (scope: string, unread: boolean) => void;
  /** The stored choice, or the defaults. The audio and video rules live in lib/view-scope resolveView. */
  getViewForScope: (scope: string) => ViewChoice;
  /** Copies a scope current choice into the defaults for new views. */
  makeViewDefault: (scope: string) => void;
  /** Copies a scope's current Layout and Open stories into the defaults and into every view that already has its own choice. */
  applyViewToAll: (scope: string) => void;
  setDefaultViewMode: (mode: ListLayout) => void;
  setDefaultOpenMode: (open: OpenStories) => void;
  setDensity: (density: Density) => void;
  setReadLaterRemoveOnRead: (on: boolean) => void;
  setShowExcerpts: (show: boolean) => void;
  setShowArticleImages: (show: boolean) => void;
  setArticleTypography: (settings: TypographySettings) => void;
  setEpubLightTheme: (theme: EpubReaderTheme) => void;
  setEpubDarkTheme: (theme: EpubReaderTheme) => void;
  setArticleLightTheme: (theme: EpubReaderTheme) => void;
  setArticleDarkTheme: (theme: EpubReaderTheme) => void;
  setOfflineMode: (enabled: boolean) => void;
  setRecentOfflineBooksLimit: (limit: number) => void;
  setShowReadingTime: (v: boolean) => void;
  setReaderToolbarHideDelay: (seconds: number) => void;
  setLightsOutTime: (time: string | null) => void;
  setAutoDownloadCount: (count: number) => void;
  setDownloadsWifiOnly: (on: boolean) => void;
  setDefaultSpeed: (speed: number) => void;
  setTrimSilence: (on: boolean) => void;
  setVoiceBoost: (on: boolean) => void;
  setAfterUpNext: (what: 'stop' | 'new') => void;
  setDefaultArrival: (arrival: Arrival) => void;
  setCalmTitles: (on: boolean) => void;
  setLiveBroadcasts: (on: boolean) => void;
  setSponsorCategories: (categories: string[]) => void;
  resetSettings: () => void;
}

const DEFAULT_SETTINGS = {
  theme: 'system' as Theme,
  einkMode: false,
  viewsByScope: {} as Record<string, ViewChoice>,
  unreadByScope: {} as Record<string, boolean>,
  defaultViewMode: 'cards' as ListLayout,
  defaultOpenMode: 'beside' as OpenStories,
  density: 'comfortable' as Density,
  readLaterRemoveOnRead: false,
  showExcerpts: true,
  showArticleImages: true,
  articleTypography: DEFAULT_ARTICLE_TYPOGRAPHY,
  epubLightTheme: 'light' as EpubReaderTheme,
  epubDarkTheme: 'dark' as EpubReaderTheme,
  articleLightTheme: 'light' as EpubReaderTheme,
  articleDarkTheme: 'dark' as EpubReaderTheme,
  offlineMode: false,
  recentOfflineBooksLimit: 10,
  showReadingTime: true,
  readerToolbarHideDelay: 4,
  lightsOutTime: null as string | null,
  autoDownloadCount: 3,
  downloadsWifiOnly: true,
  defaultSpeed: 1,
  trimSilence: false,
  voiceBoost: false,
  afterUpNext: 'stop' as 'stop' | 'new',
  defaultArrival: 'new' as Arrival,
  calmTitles: true,
  liveBroadcasts: false,
  sponsorCategories: ['sponsor', 'selfpromo', 'interaction'] as string[],
};

const ARRIVALS: readonly Arrival[] = ['up_next', 'new', 'library'];
const normalizeArrival = (v: unknown): Arrival => (ARRIVALS.includes(v as Arrival) ? (v as Arrival) : 'new');
const normalizeCategories = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((c): c is string => typeof c === 'string' && c.length > 0))] : [...DEFAULT_SETTINGS.sponsorCategories];
/** The most episodes of Up next kept downloaded on their own; the Settings control and lib/player/downloads stop here too. */
export const MAX_AUTO_DOWNLOADS = 10;
const normalizeDownloadCount = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(MAX_AUTO_DOWNLOADS, Math.round(v))) : 3);

function migrateBlob(persisted: unknown, version: number): Persisted {
  if (!persisted) {
    return persisted as Persisted;
  }
  const persistedState = persisted as Persisted;

  const legacyVariant = persistedState.themeVariant;

  if (version < 2) {
    return {
      ...persistedState,
      articleTypography: normalizeArticleTypographySettings(persistedState.articleTypography),
        einkMode: legacyVariant === 'eink' ? true : Boolean(persistedState.einkMode),
      recentOfflineBooksLimit: persistedState.recentOfflineBooksLimit ?? DEFAULT_SETTINGS.recentOfflineBooksLimit,
    };
  }

  return {
    ...persistedState,
    articleTypography: normalizeArticleTypographySettings(persistedState.articleTypography),
    recentOfflineBooksLimit: persistedState.recentOfflineBooksLimit ?? DEFAULT_SETTINGS.recentOfflineBooksLimit,
    readerToolbarHideDelay: persistedState.readerToolbarHideDelay ?? DEFAULT_SETTINGS.readerToolbarHideDelay,
  };
}

/** A localStorage key that nothing reads; removed when a save from before v16 loads. */
const NIGHT_PLACE_KEY = 'lighthouse-night-place';

function dropNightPlace(): void {
  try {
    localStorage.removeItem(NIGHT_PLACE_KEY);
  } catch {
    /* storage blocked: nothing was kept either */
  }
}

/** Settings that version 17 drops from a stored save. */
const DROPPED_V17 = [
  'hideAdsInMagazines',
  'adDetectionThreshold',
  'recentOfflineMagazinesLimit',
  'audioCategoryId',
  'videoCategoryId',
  'magazinesCategoryId',
];

/**
 * Brings a persisted save of any version to the current shape: drops settings nothing reads, resets the ones whose
 * meaning changed, and normalises the rest. The stored readingMode is ignored (the flow follows the layout). Before v11
 * the Home scope was always stored as 'list'; that is not a choice, so it goes and Home follows `defaultViewMode`.
 */
export function migrateSettings(persistedState: unknown, version: number): Persisted {
  const migrated = migrateBlob(persistedState, version);
  if (!migrated || typeof migrated !== 'object') {
    return migrated;
  }
  const rest = { ...migrated } as Persisted;
  for (const key of ['themeVariant', 'accentColor', 'confirmMarkAllRead', 'magazineExcerptLines', 'cardsExcerptLines']) delete rest[key];
  if (version < 13) {
    // Before v13 Scroll forced one column, so a stored article choice says nothing: start at Auto.
    rest.articleTypography = { ...((rest.articleTypography ?? DEFAULT_ARTICLE_TYPOGRAPHY) as typeof DEFAULT_ARTICLE_TYPOGRAPHY), columnCount: 'auto' };
  }
  rest.density = normalizeDensity(rest.density);
  if (version < 14) {
    migrateViews(rest);
  }
  rest.viewsByScope = normalizeViewsByScope(rest.viewsByScope);
  rest.defaultViewMode = normalizeLayout(rest.defaultViewMode);
  rest.defaultOpenMode = normalizeOpen(rest.defaultOpenMode);
  rest.readLaterRemoveOnRead = Boolean(rest.readLaterRemoveOnRead);
  if (version < 15) {
    // Hyphenation follows each story's language, so it starts on for articles.
    rest.articleTypography = { ...((rest.articleTypography ?? DEFAULT_ARTICLE_TYPOGRAPHY) as typeof DEFAULT_ARTICLE_TYPOGRAPHY), hyphenation: true };
  }
  delete rest.nightReading;
  if (version < 16) dropNightPlace();
  if (version < 17) {
    for (const key of DROPPED_V17) delete rest[key];
  }
  // v18: the Listen and Watch settings start at their defaults and are kept valid.
  rest.autoDownloadCount = normalizeDownloadCount(rest.autoDownloadCount);
  rest.downloadsWifiOnly = typeof rest.downloadsWifiOnly === 'boolean' ? rest.downloadsWifiOnly : true;
  rest.defaultSpeed = typeof rest.defaultSpeed === 'number' && rest.defaultSpeed >= 0.5 && rest.defaultSpeed <= 3 ? rest.defaultSpeed : 1;
  rest.trimSilence = rest.trimSilence === true;
  rest.voiceBoost = rest.voiceBoost === true;
  rest.afterUpNext = rest.afterUpNext === 'new' ? 'new' : 'stop';
  rest.defaultArrival = normalizeArrival(rest.defaultArrival);
  rest.calmTitles = typeof rest.calmTitles === 'boolean' ? rest.calmTitles : true;
  rest.liveBroadcasts = rest.liveBroadcasts === true;
  rest.sponsorCategories = normalizeCategories(rest.sponsorCategories);
  rest.lightsOutTime = typeof rest.lightsOutTime === 'string' && LIGHTS_OUT.test(rest.lightsOutTime) ? rest.lightsOutTime : null;
  // v19: new views open as Cards; a view whose layout was picked keeps it.
  if (version < 19) rest.defaultViewMode = 'cards';
  // v20: the evening and weekend editions are the person's, on the server.
  delete rest.eveningEdition;
  delete rest.weekendEdition;
  delete rest.einkPowerSavingEnabled;
  delete rest.einkDebugPanelEnabled;
  return rest;
}

function viewForScope(state: Pick<SettingsState, 'viewsByScope' | 'defaultViewMode' | 'defaultOpenMode'>, scope: string): ViewChoice {
  return state.viewsByScope[scope] ?? { layout: state.defaultViewMode, open: state.defaultOpenMode };
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      ...DEFAULT_SETTINGS,

      setTheme: (theme) => set({ theme }),
      setEinkMode: (enabled) => set({ einkMode: enabled }),
      setViewModeForScope: (scope, layout) =>
        set((state) => ({
          viewsByScope: { ...state.viewsByScope, [scope]: { ...viewForScope(state, scope), layout: normalizeLayout(layout) } },
        })),
      setOpenModeForScope: (scope, open) =>
        set((state) => ({
          viewsByScope: { ...state.viewsByScope, [scope]: { ...viewForScope(state, scope), open: normalizeOpen(open) } },
        })),
      setUnreadForScope: (scope, unread) =>
        set((state) => {
          const next = { ...state.unreadByScope };
          if (unread) next[scope] = true;
          else delete next[scope];
          return { unreadByScope: next };
        }),
      getViewForScope: (scope) => viewForScope(get(), scope),
      makeViewDefault: (scope) =>
        set((state) => {
          const current = viewForScope(state, scope);
          return { defaultViewMode: current.layout, defaultOpenMode: current.open };
        }),
      applyViewToAll: (scope) =>
        set((state) => {
          const current = viewForScope(state, scope);
          const views: Record<string, ViewChoice> = {};
          for (const key of Object.keys(state.viewsByScope)) views[key] = { ...current };
          views[scope] = { ...current };
          return { defaultViewMode: current.layout, defaultOpenMode: current.open, viewsByScope: views };
        }),
      setDefaultViewMode: (mode) => set({ defaultViewMode: normalizeLayout(mode) }),
      setDefaultOpenMode: (open) => set({ defaultOpenMode: normalizeOpen(open) }),
      setDensity: (density) => set({ density: normalizeDensity(density) }),
      setReadLaterRemoveOnRead: (on) => set({ readLaterRemoveOnRead: on }),
      setShowExcerpts: (show) => set({ showExcerpts: show }),
      setShowArticleImages: (show) => set({ showArticleImages: show }),
      setArticleTypography: (settings) => set({ articleTypography: normalizeArticleTypographySettings(settings) }),
      setEpubLightTheme: (theme) => set({ epubLightTheme: theme }),
      setEpubDarkTheme: (theme) => set({ epubDarkTheme: theme }),
      setArticleLightTheme: (theme) => set({ articleLightTheme: theme }),
      setArticleDarkTheme: (theme) => set({ articleDarkTheme: theme }),
      setOfflineMode: (enabled) => set({ offlineMode: enabled }),
      setRecentOfflineBooksLimit: (limit) => set({ recentOfflineBooksLimit: Math.max(0, Math.min(50, Math.round(limit))) }),
      setShowReadingTime: (v) => set({ showReadingTime: v }),
      setReaderToolbarHideDelay: (seconds) => set({ readerToolbarHideDelay: seconds <= 0 ? 0 : Math.max(1, Math.min(30, Math.round(seconds))) }),
      
      setLightsOutTime: (time) => set({ lightsOutTime: time && LIGHTS_OUT.test(time) ? time : null }),
      setAutoDownloadCount: (count) => set({ autoDownloadCount: normalizeDownloadCount(count) }),
      setDownloadsWifiOnly: (on) => set({ downloadsWifiOnly: on }),
      setDefaultSpeed: (speed) => set({ defaultSpeed: Math.min(3, Math.max(0.5, speed)) }),
      setTrimSilence: (on) => set({ trimSilence: on }),
      setVoiceBoost: (on) => set({ voiceBoost: on }),
      setAfterUpNext: (what) => set({ afterUpNext: what === 'new' ? 'new' : 'stop' }),
      setDefaultArrival: (arrival) => set({ defaultArrival: normalizeArrival(arrival) }),
      setCalmTitles: (on) => set({ calmTitles: on }),
      setLiveBroadcasts: (on) => set({ liveBroadcasts: on }),
      setSponsorCategories: (categories) => set({ sponsorCategories: normalizeCategories(categories) }),

      resetSettings: () => set(DEFAULT_SETTINGS),
    }),
    {
      name: KEYS.settings,
      version: 21,
      migrate: migrateSettings,
    }
  )
);

