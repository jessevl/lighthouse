/**
 * @file storage-keys.ts
 * @description Every localStorage key the app owns and the Cache Storage names.
 *
 * This module must stay dependency-free: stores import it at module-eval time, so it must not import (even
 * transitively) a store or anything that reads storage at module-eval time.
 */

/** localStorage keys (Zustand persist `name`s included). */
export const KEYS = {
  // Zustand persist
  settings: 'lighthouse-settings',
  auth: 'lighthouse-auth',
  authToken: 'lighthouse-auth-token', // the PocketBase sign-in token; never the password
  feeds: 'lighthouse-feeds',
  books: 'lighthouse-books',
  tts: 'lighthouse-tts',
  mediaQueue: 'lighthouse-media-queue',
  hues: 'lighthouse-hues',
  nowTab: 'lighthouse-now-tab', // per-device: the tab Now playing last showed (notes, chapters or transcript)
  readToday: 'lighthouse-read-today', // per-device count of stories read today
  storyProgress: 'lighthouse-story-progress', // per-device progress of the last 50 stories
  readingWeek: 'lighthouse-reading-week', // measured reading time per local day
  today: 'lighthouse-today', // Today's edition as the server bound it, with this device's place in it, for offline and a quick start (lib/edition/persist)
  readLaterMerged: 'lighthouse-read-later-merged', // progress of the one-time Starred → Read later merge
  whatsNewSeen: 'lighthouse-whats-new-seen', // the release whose What's new notes were opened on this device
  // Edition and handoff
  deviceId: 'lighthouse-device-id', // this device's id and name for handoff
  feedFrontKept: 'lighthouse-feed-front-kept', // feeds whose "Pause this feed?" card was dismissed with Keep it
  // Player
  player: 'lighthouse-player', // the last loaded item and its position, positions kept on this device, downloads made here (lib/player/local)
  videoLockNote: 'lighthouse-video-lock-note', // the phone has been told once that videos pause when it locks
  tv: 'lighthouse-tv', // live TV on this device: volume, favourite channels, the last channel, lights, captions, the view (lib/tv/prefs)
  videoLights: 'lighthouse-video-lights', // the video page with the lights down (1) or up, on this device
  videoLayout: 'lighthouse-video-layout', // the video page's layout on this device: theater (the default) or default (the side column)
  // Accounts
  lastPerson: 'lighthouse-last-person', // the id of the person who last signed in on this device: another person starts with a clean device (lib/person-switch)
  // Connection
  connection: 'lighthouse-connection',
  // Layout
  sidebarPinMode: 'lighthouse-sidebar-pin-mode',
  paneCollapsed: 'lighthouse-pane-collapsed', // the desktop pane is tucked away
  pinnedFeeds: 'lighthouse-pinned-feeds',
  // Caches kept in localStorage
  iconCache: 'lighthouse-icon-cache',
  podcastArtwork: 'lighthouse-podcast-artwork',
  lastArtwork: 'lighthouse-last-artwork', // feed id -> the picture address that last loaded, so a show whose fetch failed keeps its picture (components/listen/ShowArt)
  // Offline
  syncQueue: 'lighthouse-sync-queue', // pending offline mutations: must never be lost
  offlineItems: 'lighthouse-offline-items',
  epubLocationsRegistry: 'lighthouse-epub-locations-registry',
  // EPUB reader
  epubTypography: 'lighthouse-epub-typography',
  epubSpreadChosen: 'lighthouse-epub-spread-chosen',
  epubPace: 'lighthouse-epub-pace', // this reader's measured words per minute on this device
  // Compass (AI)
  ai: 'lighthouse-ai', // what the AI features may do and show for this person, kept so stored AI text shows offline (stores/ai)
  aiSeen: 'lighthouse-ai-seen', // not written (summaries always open), but cleared on a person switch
  aiDigest: 'lighthouse-ai-digest', // the last "While you were away" digest on this device and when it was dismissed
  aiAlsoOpen: 'lighthouse-ai-also-open', // the device shows every source of a story told by several (folding undone)
  speechCopies: 'lighthouse-speech-copies', // stories in Up next whose spoken passages are on this device: id -> voice, passages, saved at (lib/offline/speech-copies)
} as const;

/**
 * Keys that nothing reads: `dropRetiredKeys` removes them at start, so data stored under them does not linger. Today's edition, its archive, the held stories and the feed weights live on the server.
 */
export const RETIRED_KEYS: readonly string[] = ['lighthouse-edition', 'lighthouse-edition-archive', 'lighthouse-edition-held', 'lighthouse-feed-weights', 'lighthouse-eink-profiler-open'];

/** Removes the retired keys (main.tsx, at start). */
export function dropRetiredKeys(storage: Pick<Storage, 'removeItem'> = localStorage): void {
  for (const key of RETIRED_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      /* no storage */
    }
  }
}

/** Cache Storage names. */
export const CACHES = {
  offline: 'lighthouse-offline',
  epubLocations: 'lighthouse-epub-locations',
} as const;

/** sessionStorage keys (they end with the tab). */
export const SESSION_KEYS = {
  suiteSignIn: 'lighthouse-suite-signin', // the state, nonce and path of a sign-in with Yard that is under way (lib/suite-flow)
  suiteAuto: 'lighthouse-suite-auto', // set once Continue with Yard was started on its own on a public name, so a refusal does not loop (components/auth/LoginForm)
  signInReturn: 'lighthouse-signin-return', // the page a signed-out visit started from, for Continue with Yard (lib/suite-flow)
} as const;
