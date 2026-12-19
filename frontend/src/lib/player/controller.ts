/**
 * @file controller.ts
 * @description The player's brain. It starts items on the right engine, folds the engines' reports into the player state, saves the position (every 15 s, on pause, seek and end), applies the show's rules (speed, intro, outro), runs the sleep timer, and drives Up next: when an item ends it leaves the queue and the next one plays; at the end of the queue the player stops (§17).
 * api.ts is the façade over this; the views read `usePlayerStore`.
 * Used by: lib/player/api, components/player/PlayerHost.
 */
import { api } from '@/api/client';
import { useEntriesStore } from '@/stores/entries';
import { queueKey, useMediaStore } from '@/stores/media';
import { setTTSHooks, useTTSStore } from '@/stores/tts';
import { useVideoStore } from '@/lib/youtube/store';
import { useToastsStore } from '@/stores/toasts';
import { getDevice } from '@/lib/device';
import { useSettingsStore } from '@/stores/settings';
import { KEYS } from '@/lib/storage-keys';
import type { Entry, QueueItem, QueueKind, QueueName } from '@/types/api';
import { inlineChapters, loadChapters } from './chapters';
import { noteEpisodePlayed } from './downloads';
import { getEngine, loadIntent, stopOthers } from './engines';
import { continueFromNew, endingFor, frontFirst, nextToPlay } from './flow';
import { readLocal, rememberPosition, writeLocal } from './local';
import { clampSpeed } from './speed';
import { chapterAt, chapterEndAt, chapterIndexAt, endAt, episodeRate, resolveStart, wantedSound } from './rules';
import { cachedRules, loadRules, setCachedRules } from './showRules';
import { fadeVolume, sleepFor, type SleepChoice } from './sleep';
import { itemKey, usePlayerStore } from './store';
import { IDLE_PLAYER, type PlayerKind, type PlayerReport } from './types';

const P = usePlayerStore;
const media = () => useMediaStore.getState();

export const queueFor = (kind: PlayerKind): QueueName => (kind === 'video' ? 'watch_later' : 'up_next');
const listOf = (queue: QueueName): QueueItem[] => media()[queueKey(queue)];

/** Seconds of play between saves. */
export const SAVE_EVERY_MS = 15_000;

let token = 0;
/** Key of the item the engine has loaded, or null (nothing loaded, or only restored after a reload). */
let engineKey: string | null = null;
/** Key of the item whose ending was handled. */
let endedKey: string | null = null;
let lastSaveAt = 0;
let lastKeepAt = 0;
let sleepChapterEnd = Infinity;
let sleepTick: ReturnType<typeof setInterval> | null = null;

// ── Engines ──

function engineOf(kind: PlayerKind | null) {
  return getEngine(kind);
}

function loadedEngine() {
  const s = P.getState();
  return s.item && engineKey === itemKey(s.item) ? engineOf(s.kind) : undefined;
}

// ── Persistence ──

/** What the band needs to come back after a reload; the rest of the entry (its notes, its text) is fetched again. */
export function slimEntry(entry: Entry | null): Entry | null {
  if (!entry) return null;
  const enclosure = (entry.enclosures ?? []).find((e) => e.mime_type?.startsWith('audio')) ?? entry.enclosures?.[0];
  return {
    id: entry.id,
    feed_id: entry.feed_id,
    title: entry.title,
    url: entry.url,
    published_at: entry.published_at,
    duration: entry.duration,
    image_url: entry.image_url,
    status: entry.status,
    reading_time: entry.reading_time,
    content: '',
    enclosures: enclosure ? [enclosure] : null,
    feed: entry.feed ? ({ id: entry.feed.id, title: entry.feed.title, artwork_url: entry.feed.artwork_url, kind: entry.feed.kind } as Entry['feed']) : undefined,
    media_meta: entry.media_meta ? { video_id: entry.media_meta.video_id, chapters: entry.media_meta.chapters, transcript_url: entry.media_meta.transcript_url, transcript_type: entry.media_meta.transcript_type } : undefined,
  } as unknown as Entry;
}

const KEEP_EVERY_MS = 15_000;

function keepLast(force = false): void {
  const s = P.getState();
  if (!force && Date.now() - lastKeepAt < KEEP_EVERY_MS) return;
  lastKeepAt = Date.now();
  if (!s.item) {
    writeLocal({ last: null });
    return;
  }
  writeLocal({ last: { item: { ...s.item, entry: slimEntry(s.entry ?? s.item.entry) }, position: s.position, duration: s.duration, rate: s.rate, at: Date.now() } });
}

/** Saves where the episode or video is, here and on the server. Stories keep their place in the voice. */
export function saveProgress(opts: { final?: boolean; keepalive?: boolean } = {}): void {
  const s = P.getState();
  const entry = s.entry;
  // The video engine saves its own position (lib/youtube/engine); one owner.
  if (!entry || s.kind !== 'episode' || !(s.duration > 0)) return;
  const position = opts.final ? s.duration : Math.min(s.position, s.duration);
  if (!opts.final && position < 1) return;
  lastSaveAt = Date.now();
  rememberPosition(entry.id, position, s.duration);
  const device = getDevice();
  void api
    .putEntryProgress(
      entry.id,
      { fraction: position / s.duration, seconds: Math.round(position), duration: Math.round(s.duration), device_id: device.id, device_name: device.name },
      opts.keepalive ? { keepalive: true } : {},
    )
    .catch(() => {
      /* offline: the position stays on this device and the next save carries it */
    });
}

// ── Starting ──

function entryOf(item: QueueItem): Entry | null {
  if (item.entry) return item.entry;
  if (item.entry_id == null) return null;
  return useEntriesStore.getState().entries.find((e) => e.id === item.entry_id) ?? null;
}

/** Where an item starts: the newest position known, past the intro the show skips. */
function startFor(entry: Entry | null, kind: PlayerKind): number {
  if (!entry || (kind !== 'episode' && kind !== 'video')) return 0;
  const rules = kind === 'episode' ? cachedRules(entry.feed_id) : null;
  const local = readLocal().positions[entry.id];
  return resolveStart({
    server: entry.progress ? { seconds: entry.progress.seconds, updated_at: entry.progress.updated_at } : null,
    local: local ? { seconds: local.s, at: local.at } : null,
    duration: entry.duration ?? entry.progress?.duration ?? local?.d ?? 0,
    skipIntro: rules?.skip_intro ?? 0,
    skipOutro: rules?.skip_outro ?? 0,
  });
}

/**
 * Loads `item` into its engine and, with `autoplay`, plays it. `startAt` overrides the resume position (used when the band comes back after a reload).
 * Rules that are not known yet are applied when they arrive, so the first sound never waits for the network.
 */
export function startItem(item: QueueItem, autoplay: boolean, startAt?: number): void {
  saveProgress();
  const mine = ++token;
  const entry = entryOf(item);
  const kind = item.kind;
  stopOthers(kind);
  const rules = kind === 'episode' && entry ? cachedRules(entry.feed_id) : null;
  const from = startAt ?? startFor(entry, kind);
  const rate = kind === 'episode' ? episodeRate(rules, useSettingsStore.getState().defaultSpeed) : kind === 'video' ? 1 : useTTSStore.getState().speed;
  endedKey = null;
  lastSaveAt = Date.now();
  P.setState({
    item,
    entry,
    kind,
    playing: false,
    position: from,
    duration: entry?.duration ?? entry?.progress?.duration ?? 0,
    rate,
    chapter: null,
    rules,
    chapters: kind === 'episode' || kind === 'video' ? inlineChapters(entry) : [],
  });
  if (kind === 'episode' || kind === 'video') {
    void loadChapters(entry).then((list) => {
      if (mine === token && list.length > 0) P.setState({ chapters: list });
    });
  }
  keepLast(true);

  const engine = engineOf(kind);
  if (!engine) {
    engineKey = null;
    return;
  }
  engineKey = itemKey(item);
  loadIntent.autoplay = autoplay;
  const loaded = engine.load(item, entry, from);
  const go = () => {
    if (mine !== token) return;
    // A video keeps the channel's own speed (the video engine sets it).
    if (kind !== 'video') engine.setRate(rate);
    if (kind === 'episode') syncSound();
    if (autoplay) engine.play();
  };
  if (loaded && typeof (loaded as Promise<void>).then === 'function') {
    (loaded as Promise<void>).then(go).catch(() => {
      if (mine === token) useToastsStore.getState().push({ message: 'Could not load that. It stays paused.', durationMs: 5000 });
    });
  }
  else go();

  // Rules that were not cached: apply them when they arrive.
  if (kind === 'episode' && entry && !rules) {
    void loadRules(entry.feed_id).then((late) => {
      if (!late || mine !== token) return;
      P.setState({ rules: late });
      syncSound();
      const s = P.getState();
      const wanted = episodeRate(late, useSettingsStore.getState().defaultSpeed);
      if (s.rate === 1 && wanted !== 1) setRateTo(wanted, { remember: false });
      if (s.position < late.skip_intro) seekTo(late.skip_intro);
    });
  }
}

/** Nothing plays any more: the engines stop and the player is idle. The queue is left as it is. */
export function stopPlayer(): void {
  saveProgress();
  token++;
  stopOthers(null);
  engineKey = null;
  clearSleep();
  P.setState({ ...IDLE_PLAYER, rules: null, chapters: [] });
  keepLast(true);
}

// ── Reports ──

export function onReport(r: PlayerReport, from?: PlayerKind): void {
  const s = P.getState();
  if (!s.item) return;
  if (from && from !== s.kind) return;
  if (s.kind === 'video') followVideo(r);
  // A report before this item was handed to its engine is the old item's.
  if (engineKey !== itemKey(s.item)) return;
  const now = Date.now();
  const duration = r.duration > 0 ? r.duration : s.duration;
  const position = Math.max(0, r.position);
  const chapter = r.chapter !== undefined ? r.chapter : chapterAt(s.chapters, position);
  const moved = Math.abs(position - s.position) >= 0.45 || r.playing !== s.playing || duration !== s.duration || chapter?.title !== s.chapter?.title;
  if (!moved && !r.ended) return;
  P.setState({ position, duration, playing: r.playing, chapter });

  // A video's ending (played, Play all) belongs to the video engine; it opens the next one itself.
  if (r.ended && s.kind !== 'video') {
    handleEnded();
    return;
  }
  if (s.kind === 'episode' && r.playing && s.rules && s.rules.skip_outro > 0 && duration > 0 && position >= endAt(duration, s.rules.skip_outro)) {
    handleEnded();
    return;
  }
  // Sleep: end of chapter (a chapter before the last; the last is the end of the episode)
  if (s.sleep?.kind === 'end' && s.sleep.chapter && (s.kind === 'episode' || s.kind === 'video') && r.playing && sleepChapterEnd < duration - 1 && position >= sleepChapterEnd - 0.3) {
    loadedEngine()?.pause();
    clearSleep();
  }
  if (r.playing && now - lastSaveAt >= SAVE_EVERY_MS) saveProgress();
  if (!r.playing && s.playing) saveProgress();
  if (!r.playing && s.playing) keepLast(true);
  else keepLast();
}

/** The video engine may have moved to another video (Play all): the player's item follows it. */
function followVideo(r: PlayerReport): void {
  void r;
  const s = P.getState();
  const current = useVideoStore.getState().entry;
  if (!current || current.id === s.entry?.id) return;
  const row = media().watchLater.find((i) => i.entry_id === current.id);
  if (!row) return;
  P.setState({ item: row, entry: current, position: 0, duration: current.duration ?? 0, chapters: inlineChapters(current), chapter: null });
  engineKey = itemKey(row);
  endedKey = null;
}

/** The item is over: set it played (an episode or video; that marks it read and drops its row), or take its row out (a story, which is also marked read). Then the next one plays; at the end of the queue the player stops. */
export function handleEnded(): void {
  const s = P.getState();
  const item = s.item;
  if (!item) return;
  const key = itemKey(item);
  if (endedKey === key) return;
  endedKey = key;
  saveProgress({ final: true });
  const entry = s.entry;
  const action = endingFor(item.kind);
  if (item.kind === 'episode' && entry) noteEpisodePlayed(entry.id);
  if (action.type === 'state' && entry) void media().setState(entry.id, action.state);
  else {
    void media().remove(item.id);
    if (action.type === 'remove' && action.markRead && entry) void useEntriesStore.getState().markAsRead(entry.id);
  }
  const asleep = s.sleep?.kind === 'end';
  clearSleep();
  loadedEngine()?.pause();
  if (item.kind === 'video') {
    stopPlayer();
    return;
  }
  const next = nextToPlay(listOf(item.queue), item);
  if (!next) {
    if (item.kind === 'episode' && !asleep && useSettingsStore.getState().afterUpNext === 'new') {
      void continueWithNew(entry?.id ?? null);
      return;
    }
    stopPlayer();
    return;
  }
  // "End of episode" or "End of chapter" at the end: the next item waits, loaded, instead of playing.
  startItem(next, !asleep);
}

/** Up next has run out and Settings say to go on: the newest episode in New plays (it moves to Up next as anything played does), else the player stops. */
async function continueWithNew(endedId: string | null): Promise<void> {
  const mine = token;
  const pick = await api
    .getEntries({ kind: 'show', media_state: 'new', order: 'published_at', direction: 'desc', limit: 8 })
    .then((res) => continueFromNew(res.entries ?? [], endedId))
    .catch(() => null);
  // Something else started meanwhile: leave it be.
  if (mine !== token || P.getState().playing) return;
  if (!pick) {
    stopPlayer();
    return;
  }
  useToastsStore.getState().push({ message: 'Up next is empty. Continuing with New.', durationMs: 4000 });
  playNow('episode', pick);
}

// ── Controls ──

export function togglePlay(): void {
  const s = P.getState();
  if (!s.item) {
    const first = media().upNext[0];
    if (first) startItem(first, true);
    return;
  }
  const engine = loadedEngine();
  if (!engine) {
    startItem(s.item, true, s.position);
    return;
  }
  if (s.playing) engine.pause();
  else engine.play();
}

export function play(): void {
  const s = P.getState();
  if (s.item && !s.playing) togglePlay();
}

export function seekTo(sec: number): void {
  const s = P.getState();
  if (!s.item) return;
  const max = s.duration > 0 ? s.duration : Infinity;
  const to = Math.max(0, Math.min(sec, max));
  P.setState({ position: to, chapter: chapterAt(s.chapters, to) ?? s.chapter });
  loadedEngine()?.seek(to);
  if (s.sleep?.kind === 'end' && s.sleep.chapter) sleepChapterEnd = chapterEndAt(s.chapters, to, s.duration);
  saveProgress();
}

export function skip(delta: number): void {
  seekTo(P.getState().position + delta);
}

/** Next in Up next from the controls: the next item (this one leaves the queue unplayed). */
export function next(): void {
  const s = P.getState();
  const item = s.item;
  if (!item) {
    togglePlay();
    return;
  }
  saveProgress();
  void media().remove(item.id);
  const following = nextToPlay(listOf(item.queue), item);
  if (following) startItem(following, true);
  else stopPlayer();
}

/** Back to the start of the chapter or item; within three seconds of a chapter's start, the chapter before. */
export function previous(): void {
  previousChapter();
}

export function previousChapter(): void {
  const s = P.getState();
  const i = chapterIndexAt(s.chapters, s.position);
  if (i < 0) return seekTo(0);
  if (s.position - s.chapters[i].t > 3 || i === 0) return seekTo(s.chapters[i].t);
  seekTo(s.chapters[i - 1].t);
}

export function nextChapter(): void {
  const s = P.getState();
  const following = s.chapters[chapterIndexAt(s.chapters, s.position) + 1];
  if (following) seekTo(following.t);
  else next();
}

/** Plays one item of a queue: it moves to the top (the first item is the one playing). */
export function playQueueItem(itemId: string): void {
  const found = [...media().upNext, ...media().watchLater].find((i) => i.id === itemId);
  if (!found) return;
  const cur = P.getState().item;
  if (cur && itemKey(cur) === itemKey(found) && engineKey === itemKey(cur)) {
    play();
    return;
  }
  const list = listOf(found.queue);
  if (list[0]?.id !== found.id) void media().reorder(found.queue, frontFirst(list, found.id));
  startItem(listOf(found.queue).find((i) => itemKey(i) === itemKey(found)) ?? found, true);
}

/** Puts the entry first in its queue and plays it. The entry that is already loaded toggles (a video only plays). */
export function playNow(kind: PlayerKind, entry: Entry): void {
  const cur = P.getState().item;
  if (cur && cur.kind === kind && cur.entry_id === entry.id && engineKey === itemKey(cur)) {
    if (kind === 'video') play();
    else togglePlay();
    return;
  }
  const queue = queueFor(kind);
  void media().add(queue, kind as QueueKind, entry, 'first');
  const item = listOf(queue).find((i) => i.kind === kind && i.entry_id === entry.id);
  if (item) startItem(item, true);
}

/**
 * The video engine is starting a video by itself (the video page's own controls and keys, a timestamp, Play all, a page opened from a tile): the player takes it over as Play now would, so whatever else was playing stops and the band shows the video. One thing plays at a time.
 * Returns false when the player already has this video loaded (nothing to do), true when it started the video through the player.
 */
export function claimVideo(entry: Entry): boolean {
  const cur = P.getState().item;
  if (cur && cur.kind === 'video' && cur.entry_id === entry.id && engineKey === itemKey(cur)) return false;
  playNow('video', entry);
  return true;
}

// ── Sound options ──

/** Tells the episode engine whether trim silence and voice boost are wanted: the show's choice, else the default in Settings. */
export function syncSound(): void {
  const s = P.getState();
  if (s.kind !== 'episode') return;
  const d = useSettingsStore.getState();
  loadedEngine()?.setEffects?.(wantedSound(s.rules, { trim: d.trimSilence, boost: d.voiceBoost }));
}

useSettingsStore.subscribe((now, before) => {
  if (now.trimSilence !== before.trimSilence || now.voiceBoost !== before.voiceBoost) syncSound();
});

// ── Rate ──

let rateTimer: ReturnType<typeof setTimeout> | null = null;

function setRateTo(rate: number, opts: { remember: boolean; scope?: 'show' | 'all' }): void {
  const s = P.getState();
  P.setState({ rate });
  loadedEngine()?.setRate(rate);
  if (!opts.remember) return;
  if (s.kind === 'story' && useTTSStore.getState().speed !== rate) useTTSStore.getState().setSpeed(rate);
  if (s.kind === 'episode' && opts.scope === 'all') useSettingsStore.getState().setDefaultSpeed(rate);
  // An episode's speed is the show's: it is kept as the show's rule ("for everything" clears the show's own, so it follows the default).
  if (s.kind === 'episode' && s.entry) {
    const stored = opts.scope === 'all' ? 1 : rate;
    const feedId = s.entry.feed_id;
    if (rateTimer) clearTimeout(rateTimer);
    rateTimer = setTimeout(() => {
      void api
        .updateFeedMedia(feedId, { speed: stored })
        .then((rules) => {
          setCachedRules(feedId, rules);
          if (P.getState().entry?.feed_id === feedId) P.setState({ rules });
        })
        .catch(() => {
          /* the speed still holds for this session */
        });
    }, 800);
  }
}

/** Sets the speed. For an episode `scope` says whether it is kept for this show (the default) or as the speed of everything. */
export function setRate(rate: number, scope: 'show' | 'all' = 'show'): void {
  setRateTo(clampSpeed(rate), { remember: true, scope });
}

// ── Sleep ──

function stopSleepTick(): void {
  if (sleepTick) clearInterval(sleepTick);
  sleepTick = null;
}

export function clearSleep(): void {
  stopSleepTick();
  sleepChapterEnd = Infinity;
  if (P.getState().sleep) {
    P.setState({ sleep: null });
    loadedEngine()?.setVolume?.(1);
  }
}

export function setSleep(choice: SleepChoice | null): void {
  stopSleepTick();
  const s = P.getState();
  const sleep = sleepFor(choice, Date.now());
  sleepChapterEnd = choice === 'chapter' && (s.kind === 'episode' || s.kind === 'video') ? chapterEndAt(s.chapters, s.position, s.duration) : Infinity;
  P.setState({ sleep });
  loadedEngine()?.setVolume?.(1);
  if (sleep?.kind === 'minutes') {
    sleepTick = setInterval(() => {
      const cur = P.getState();
      if (cur.sleep?.kind !== 'minutes') return stopSleepTick();
      const left = cur.sleep.endsAt - Date.now();
      loadedEngine()?.setVolume?.(fadeVolume(left));
      if (left <= 0) {
        loadedEngine()?.pause();
        clearSleep();
      }
    }, 500);
  }
}

// ── Boot ──

/** How long after it last played an item still comes back with a reload. */
export const RESTORE_WITHIN_MS = 12 * 3_600_000;

const RESTORABLE: ReadonlySet<string> = new Set<PlayerKind>(['episode', 'story', 'video']);

/** The band after a reload: the last item, loaded in the state and paused, when it played in the last 12 hours. It plays from where it stopped when play is pressed. An older (or undated) one is not brought back: the band stays away until something plays. */
export function restoreLast(now: number = Date.now()): void {
  if (P.getState().item) return;
  const last = readLocal().last;
  if (!last) return;
  if (!last.at || now - last.at > RESTORE_WITHIN_MS) return;
  const { item } = last;
  // A saved kind this client does not play is not brought back.
  if (!item || !RESTORABLE.has(item.kind)) return;
  const entry = item.entry;
  engineKey = null;
  // The notes and the text were not kept: fetch them quietly.
  if (entry && !entry.content && item.entry_id != null) {
    void api
      .getEntry(item.entry_id)
      .then((full) => {
        if (P.getState().item?.entry_id === item.entry_id) P.setState({ entry: full, chapters: inlineChapters(full) });
      })
      .catch(() => undefined);
  }
  P.setState({
    ...IDLE_PLAYER,
    item,
    entry,
    kind: item.kind,
    position: last.position,
    duration: last.duration,
    rate: last.rate || 1,
    rules: cachedRules(entry?.feed_id),
    chapters: item.kind === 'episode' || item.kind === 'video' ? inlineChapters(entry) : [],
  });
}

/** The page is hiding: keep the position. (A video's lock-screen notice belongs to the video engine.) */
function onHidden(): void {
  saveProgress({ keepalive: true });
}

/** Starts the controller's listeners. Returns the stop function. */
export function bootPlayer(): () => void {
  try {
    // The queue lives on the server: drop a copy stored on this device.
    localStorage.removeItem(KEYS.mediaQueue);
  } catch {
    /* storage blocked */
  }
  restoreLast();
  setTTSHooks({ done: () => handleEnded() });

  const unsubscribe = useMediaStore.subscribe((m) => {
    const s = P.getState();
    // Prefetch the rules of the shows at the top of Up next.
    m.upNext.slice(0, 3).forEach((i) => void loadRules(i.entry?.feed_id));
    if (!s.item) return;
    const list = s.item.queue === 'watch_later' ? m.watchLater : m.upNext;
    const found = list.find((i) => itemKey(i) === itemKey(s.item as QueueItem));
    if (found && found.id !== s.item.id) P.setState({ item: found, entry: s.entry ?? found.entry });
    // A restored item that another device played meanwhile is not waiting any more.
    if (!found && engineKey === null && !s.playing && list.length > 0) P.setState({ ...IDLE_PLAYER, rules: null, chapters: [] });
  });
  void media().load('up_next');

  const hidden = () => {
    if (document.visibilityState === 'hidden') onHidden();
  };
  const leave = () => saveProgress({ keepalive: true });
  document.addEventListener('visibilitychange', hidden);
  window.addEventListener('pagehide', leave);
  return () => {
    unsubscribe();
    document.removeEventListener('visibilitychange', hidden);
    window.removeEventListener('pagehide', leave);
    stopSleepTick();
    setTTSHooks({});
  };
}

/** Test hook: forget the engine bookkeeping. */
export function resetController(): void {
  token = 0;
  engineKey = null;
  endedKey = null;
  lastSaveAt = 0;
  lastKeepAt = 0;
  stopSleepTick();
  sleepChapterEnd = Infinity;
  P.setState({ ...IDLE_PLAYER, rules: null, chapters: [], sheetOpen: false });
}

export { itemKey };
