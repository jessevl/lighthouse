/**
 * @file engine.ts
 * @description The video engine: one YouTube IFrame player for the whole app, created inside the VideoHost layer and never moved. It registers with the player façade as the `video` engine, reports the position four times a second, resumes from the entry's saved seconds, saves progress itself (every 15 s while playing, on pause, on end and when the page hides) through `putEntryProgress`, skips sponsor segments with an Undo, and marks a finished video played. The screens read it through `useVideoStore`.
 * Playback is private: the embed comes from youtube-nocookie with YouTube's own controls off; Lighthouse draws the controls.
 * Used by: components/watch (VideoHost, video page, grid), lib/player/api (through registerEngine).
 */
import { api } from '@/api/client';
import { getDevice } from '@/lib/device';
import { claimVideo, registerEngine, report } from '@/lib/player/api';
import type { PlayerEngine } from '@/lib/player/types';
import { extractYouTubeId } from '@/lib/utils';
import { useMediaStore } from '@/stores/media';
import { useSettingsStore } from '@/stores/settings';
import { toastUndo } from '@/stores/toasts';
import type { CaptionTrack, Entry } from '@/types/api';
import { chapterAt, chaptersFor, nearestRate, nextInQueue, nextInSession, resumePoint, type VideoChapter } from './chapters';
import { loadYouTubeApi, YT_STATE, type YTPlayer } from './loader';
import type { HostTarget } from './slots';
import { findSkip, getChannelRules, getSegments, segmentKey, skipMessage } from './sponsor';
import { pickTrack, trackKey } from './captions';
import { loadPromoMs, promoCoverSeconds, TITLE_CARD_S } from './promo';
import { IDLE_VIDEO, sayOnVideo, useVideoStore, type SkipNote } from './store';

export const TICK_MS = 250;
export const SAVE_EVERY_MS = 15_000;
/** Seconds of playing before the still is taken off the frame. */
export const FRAME_AFTER_S = 0.6;
/** What changes when YouTube's own controls are on: its bar, its keyboard and its full-screen button. */
export const NATIVE_VARS = { controls: 1, disablekb: 0, fs: 1 } as const;
/** How long a hidden layer waits before pausing (the band may be about to mount). */
const HIDE_PAUSE_MS = 400;

/** YouTube's own controls, related videos, annotations and keyboard are off; captions start off (cc_load_policy 0) and are ours to switch. */
/** The language of YouTube's own text in the frame (the paid-promotion notice, the title card): the browser's, not the one YouTube guesses from the network, so the cover over the notice (watch/Fill: `longText`) is sized for the words that really show. */
export const embedLanguage = (): string => (typeof navigator !== 'undefined' && navigator.language ? navigator.language.split('-')[0] : 'en') || 'en';
export const PLAYER_VARS = { hl: embedLanguage(), controls: 0, rel: 0, iv_load_policy: 3, playsinline: 1, modestbranding: 1, disablekb: 1, cc_load_policy: 0, fs: 0 } as const;
export const PLAYER_HOST = 'https://www.youtube-nocookie.com';

export function videoIdOf(entry: Pick<Entry, 'media_meta' | 'url'>): string | null {
  return entry.media_meta?.video_id || (entry.url ? extractYouTubeId(entry.url) : null) || null;
}

interface Pending {
  videoId: string;
  start: number;
  play: boolean;
}

const set = (patch: Partial<ReturnType<typeof useVideoStore.getState>>) => useVideoStore.setState(patch);
const get = () => useVideoStore.getState();

class VideoEngine {
  private holder: HTMLElement | null = null;
  private player: YTPlayer | null = null;
  private creating: Promise<void> | null = null;
  private pending: Pending | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private done = new Set<string>();
  private chapters: VideoChapter[] = [];
  private lastSave = 0;
  private token = 0;
  private rateTouched = false;
  private needsRate = false;
  private needsCaptions = true;
  /** The track picked from the menu in this visit, kept for the next video. */
  private pickedKey: string | null = null;
  /** Where the first PLAYING report of this video was; the still goes once the picture has moved past it. */
  private frameFrom: number | null = null;
  /** The clock time of this video's first PLAYING report: YouTube's overlays run on the clock, not on the position, so a seek does not end them. */
  private playStart: number | null = null;
  /** The second this video started from, to tell whether a fresher saved place may still move it. */
  private startedAt = 0;
  private wired = false;
  /** The player was built with YouTube's own controls (see setNative). */
  private native = false;
  /** The video that was showing when something else took the player: Play on its page starts it again, through the player. */
  private parked: { entry: Entry; position: number } | null = null;

  /** The layer hands over the element the player is created in. */
  attach(holder: HTMLElement | null): void {
    this.holder = holder;
    if (holder && this.pending) void this.ensurePlayer();
    if (!this.wired && typeof window !== 'undefined') {
      this.wired = true;
      window.addEventListener('pagehide', () => this.save(true));
    }
  }

  /** Makes the engine known to the player façade. Returns the unregister function. */
  register(): () => void {
    const engine: PlayerEngine = {
      kind: 'video',
      load: (_item, entry, startAt) => {
        if (entry) this.open(entry, startAt);
      },
      play: () => this.play(),
      pause: () => this.pause(),
      seek: (sec) => this.seek(sec),
      setRate: (rate) => this.setRate(rate),
      stop: () => this.stop(),
    };
    return registerEngine(engine);
  }

  /** Loads a video and plays it. The same video again just carries on (or starts over if it had ended). */
  open(entry: Entry, startAt?: number): void {
    const videoId = videoIdOf(entry);
    const s = get();
    this.parked = null;
    if (s.entry?.id === entry.id && s.videoId) {
      // The player takes the video first (stopping a podcast or a story); it then comes back here through load.
      if (claimVideo(entry)) return;
      if (s.ended) {
        this.seek(0);
        this.play();
      } else if (!s.playing && !s.error) this.play();
      return;
    }
    if (!videoId) {
      set({ ...IDLE_VIDEO, entry, error: 'This video has no address we can play.', target: s.target, playAll: s.playAll, session: s.session });
      return;
    }
    if (s.entry) this.save();
    if (this.native) this.dropPlayer(); // a native-controls player is for one video only
    const token = ++this.token;
    this.done = new Set();
    this.frameFrom = null;
    this.playStart = null;
    this.rateTouched = false;
    this.needsRate = true;
    this.chapters = chaptersFor(entry);
    this.lastSave = Date.now();
    const start = startAt != null && startAt >= 0 ? startAt : resumePoint(entry);
    this.startedAt = start;
    set({
      ...IDLE_VIDEO,
      entry,
      videoId,
      position: start,
      duration: entry.duration ?? 0,
      target: s.target,
      listenOnly: s.listenOnly,
      fullscreen: s.fullscreen,
      playAll: s.playAll,
      session: s.session,
      volume: s.volume,
      muted: s.muted,
      captions: s.captions,
    });
    this.needsCaptions = true;
    this.pending = { videoId, start, play: true };
    void this.ensurePlayer();
    void this.loadSegments(entry, videoId, token);
    void this.loadCaptionTracks(videoId, token);
    void loadPromoMs(videoId).then((promoMs) => {
      if (token === this.token) set({ promoMs });
    });
    void getChannelRules(entry.feed_id).then((rules) => {
      if (token === this.token && !this.rateTouched && rules.speed && rules.speed !== 1) this.setRate(rules.speed, false);
    });
    // One thing plays at a time: whatever the player had stops, and the band shows this video.
    claimVideo(entry);
  }

  private async loadSegments(entry: Entry, videoId: string, token: number): Promise<void> {
    const rules = await getChannelRules(entry.feed_id);
    if (!rules.skip_sponsors) return;
    const segments = await getSegments(videoId, useSettingsStore.getState().sponsorCategories);
    if (token === this.token) set({ segments });
  }

  private async ensurePlayer(): Promise<void> {
    if (this.player) {
      this.applyPending();
      return;
    }
    if (!this.holder) return; // attach() will call us again
    if (this.creating) return this.creating;
    const holder = this.holder;
    this.creating = (async () => {
      try {
        const YT = await loadYouTubeApi();
        const first = this.pending;
        const mount = document.createElement('div');
        holder.appendChild(mount);
        const player = new YT.Player(mount, {
          host: PLAYER_HOST,
          width: '100%',
          height: '100%',
          ...(first ? { videoId: first.videoId } : {}),
          playerVars: { ...PLAYER_VARS, ...(this.native ? NATIVE_VARS : {}), autoplay: 1, start: Math.floor(first?.start ?? 0) },
          events: {
            onReady: () => {
              this.player = player;
              set({ ready: true });
              // A newer video may have been asked for while the player was starting.
              if (this.pending && this.pending.videoId !== first?.videoId) this.applyPending();
              else {
                const wantsPlay = this.pending?.play ?? true;
                this.pending = null;
                if (!wantsPlay) player.pauseVideo();
                this.afterLoad();
              }
            },
            onStateChange: (e) => this.onState(e.data),
            onError: (e) => this.onError(e.data),
          },
        });
      } catch (err) {
        set({ error: err instanceof Error ? err.message : 'Could not load the YouTube player' });
      } finally {
        this.creating = null;
      }
    })();
    return this.creating;
  }

  /** Takes the player out (its iframe goes with it) so the next one is built from scratch. */
  private dropPlayer(): void {
    const p = this.player;
    this.player = null;
    this.native = false;
    this.pending = null;
    try {
      p?.destroy();
    } catch {
      /* already gone */
    }
    this.holder?.replaceChildren();
  }

  /**
   * Quality is not ours to set: the IFrame API's setPlaybackQuality does nothing. What can be done is to hand the video to
   * YouTube's own controls: the same video is built again at the same second with `controls=1`, our layer steps aside
   * (VideoHost: no catch layer, no controls, no veil) and `native` tells the page to show a pill that comes back. The
   * frame is rebuilt in the same host layer, which stays where it is (a moved iframe reloads; this replaces it,
   * so the video reloads once, which is the price the menu names). One video only: the next one is ours again.
   */
  setNative(on: boolean): void {
    const s = get();
    if (!s.videoId || !s.ready || s.native === on) return;
    const start = Math.max(0, Math.floor(this.player?.getCurrentTime?.() ?? s.position));
    const rate = s.rate;
    this.dropPlayer();
    this.native = on;
    this.needsCaptions = true;
    this.needsRate = rate !== 1;
    this.frameFrom = null;
    this.playStart = null;
    this.pending = { videoId: s.videoId, start, play: true };
    set({ native: on, ready: false, playing: false, framed: on, settled: on, promoClear: on, position: start });
    void this.ensurePlayer();
  }

  /** The player exists: send it what is waiting. */
  private applyPending(): void {
    const p = this.player;
    const next = this.pending;
    if (!p || !next) return;
    this.pending = null;
    p.loadVideoById({ videoId: next.videoId, startSeconds: next.start });
    if (!next.play) p.pauseVideo();
    set({ ready: true, error: null });
    this.afterLoad();
  }

  private afterLoad(): void {
    const p = this.player;
    if (!p) return;
    try {
      const rate = get().rate;
      if (rate !== 1) p.setPlaybackRate(nearestRate(rate, p.getAvailablePlaybackRates()));
    } catch {
      /* the player is not ready for that yet; the first PLAYING state tries again */
    }
  }

  private onState(state: number): void {
    const p = this.player;
    if (state === YT_STATE.PLAYING && this.needsCaptions && p) {
      this.needsCaptions = false;
      this.applyCaptions();
      this.applyVolume();
    }
    if (state === YT_STATE.PLAYING && this.needsRate && p) {
      this.needsRate = false;
      try {
        p.setPlaybackRate(nearestRate(get().rate, p.getAvailablePlaybackRates()));
      } catch {
        /* ignore */
      }
    }
    const before = get();
    // The clock runs only while the video plays; pause and end report one last state and stop it.
    if (state === YT_STATE.PLAYING || state === YT_STATE.BUFFERING) this.startTimer();
    this.tick();
    if (state === YT_STATE.PAUSED || state === YT_STATE.ENDED) this.stopTimer();
    if (state === YT_STATE.PAUSED && before.playing) this.save();
  }

  private onError(code: number): void {
    const text =
      code === 101 || code === 150 || code === 153
        ? "This video can't be played here. Open it on YouTube."
        : code === 100
          ? 'This video is no longer available.'
          : 'This video could not be played.';
    set({ error: text, playing: false });
  }

  // ─── The clock ────────────────────────────────────────────────

  private startTimer(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private tick(): void {
    const p = this.player;
    const s = get();
    if (!p || !s.entry || !s.ready) return;
    let position: number;
    let duration: number;
    let state: number;
    try {
      position = p.getCurrentTime();
      duration = p.getDuration();
      state = p.getPlayerState();
    } catch {
      return;
    }
    if (!Number.isFinite(position)) return;
    if (!(duration > 0)) duration = s.duration || s.entry.duration || 0;
    const ended = state === YT_STATE.ENDED;
    const playing = state === YT_STATE.PLAYING || (state === YT_STATE.BUFFERING && s.playing);
    // Right after a load the player still reports the old video: wait for it to start.
    if (state === YT_STATE.UNSTARTED || state === YT_STATE.CUED) {
      if (!s.playing) return;
    }

    if (playing) {
      const seg = findSkip(s.segments, position, this.done);
      if (seg) {
        this.skipSegment(p, seg, position);
        position = seg.end;
      }
    }

    // The still stays over the frame until the picture has moved on for a moment: YouTube draws its own title card first.
    let framed = s.framed;
    if (!framed && state === YT_STATE.PLAYING) {
      if (this.frameFrom == null) this.frameFrom = position;
      else if (Math.abs(position - this.frameFrom) >= FRAME_AFTER_S) framed = true;
    }
    if (framed !== s.framed) set({ framed });
    if (state === YT_STATE.PLAYING && this.playStart == null) this.playStart = Date.now();
    if (framed && this.playStart != null && (!s.settled || !s.promoClear)) {
      const played = (Date.now() - this.playStart) / 1000;
      if (!s.settled && played >= TITLE_CARD_S) set({ settled: true });
      if (!s.promoClear && played >= promoCoverSeconds(s.promoMs)) set({ promoClear: true });
    }
    const changed = position !== s.position || playing !== s.playing || ended !== s.ended || duration !== s.duration;
    if (changed) set({ position, duration, playing, ended });
    if (changed || playing) report({ position, duration, playing, ended, chapter: chapterAt(this.chapters, position) }, 'video');

    if (ended && !s.ended) this.onEnded();
    else if (playing && Date.now() - this.lastSave >= SAVE_EVERY_MS) this.save();
  }

  private skipSegment(p: YTPlayer, seg: { start: number; end: number; category: string }, from: number): void {
    this.done.add(segmentKey(seg));
    p.seekTo(seg.end, true);
    const seconds = Math.max(1, seg.end - from);
    const note: SkipNote = { segment: seg, seconds, at: Date.now() };
    set({ skippedSeconds: get().skippedSeconds + seconds, skippedCount: get().skippedCount + 1, lastSkip: note });
    // On the video page the layer shows its own chip; anywhere else the toast carries the Undo.
    if (get().target !== 'stage') toastUndo(skipMessage(seconds), () => this.undoSkip(note));
  }

  /** Undo a skip: go back to where it began and leave that segment alone from now on. */
  undoSkip(note: SkipNote): void {
    this.done.add(segmentKey(note.segment));
    this.seek(Math.max(0, note.segment.end - note.seconds));
    const s = get();
    set({ skippedSeconds: Math.max(0, s.skippedSeconds - note.seconds), skippedCount: Math.max(0, s.skippedCount - 1), lastSkip: s.lastSkip === note ? null : s.lastSkip });
  }

  private onEnded(): void {
    this.save();
    const s = get();
    const entry = s.entry;
    if (!entry) return;
    const media = useMediaStore.getState();
    const next = s.session ? nextInSession(s.session, entry.id) : (nextInQueue(media.watchLater, entry.id)?.entry ?? null);
    void media.setState(entry.id, 'played');
    if (s.playAll && next) {
      this.open(next);
      if (media.watchView.name === 'video') media.setWatchView({ name: 'video', entryId: next.id });
    } else if (!next) {
      set({ playAll: false, session: null });
    }
  }

  // ─── Progress ─────────────────────────────────────────────────

  /** Where this device is in the video, to the server (the same record stories use, so every device resumes). */
  save(final = false): void {
    const { entry, position, duration } = get();
    this.lastSave = Date.now();
    if (!entry || !(duration > 0) || position < 1) return;
    const device = getDevice();
    void api
      .putEntryProgress(
        entry.id,
        { fraction: Math.min(1, position / duration), seconds: position, duration, device_id: device.id, device_name: device.name },
        { keepalive: final },
      )
      .catch(() => {
        /* offline: the next save carries the position */
      });
  }

  /** Where this video stopped when something else took the player (or the band was closed), or null. Its page shows it waiting there; Play starts it again. */
  parkedAt(entryId: string): number | null {
    return !get().entry && this.parked?.entry.id === entryId ? this.parked.position : null;
  }

  // ─── Controls ─────────────────────────────────────────────────

  play(): void {
    // Stopped because something else played: the frame may still hold the video, so it starts again through the player rather than under it.
    if (!get().entry && this.parked) {
      const { entry, position } = this.parked;
      this.open(entry, position);
      return;
    }
    const entry = get().entry;
    if (entry && claimVideo(entry)) return;
    const p = this.player;
    if (!p) {
      if (this.pending) this.pending.play = true;
      return;
    }
    if (get().ended) this.seek(0);
    p.playVideo();
  }

  pause(): void {
    const p = this.player;
    if (!p) {
      if (this.pending) this.pending.play = false;
      return;
    }
    p.pauseVideo();
  }

  toggle(): void {
    if (get().playing) this.pause();
    else this.play();
  }

  /**
   * A fresher copy of the entry came back from the server (the place may have been saved on another device since the
   * list was loaded): when this device has barely started, carry on from the newer place. A video moved on or sought
   * elsewhere is left alone.
   */
  refreshResume(full: Entry): void {
    const s = get();
    if (s.entry?.id !== full.id || s.ended || this.startedAt == null) return;
    const fresh = resumePoint(full);
    if (Math.abs(fresh - this.startedAt) < 5) return;
    if (s.position < this.startedAt - 1 || s.position > this.startedAt + 3) return;
    this.startedAt = fresh;
    set({ entry: { ...s.entry, progress: full.progress } });
    this.seek(fresh);
  }

  seek(sec: number): void {
    if (!get().entry && this.parked) {
      this.parked.position = Math.max(0, sec);
      return;
    }
    const p = this.player;
    const duration = get().duration;
    const to = Math.max(0, duration > 0 ? Math.min(duration, sec) : sec);
    if (!p) {
      if (this.pending) this.pending.start = to;
      set({ position: to });
      return;
    }
    p.seekTo(to, true);
    set({ position: to, ended: false });
  }

  seekBy(delta: number): void {
    this.seek(get().position + delta);
  }

  setRate(rate: number, byUser = true): void {
    if (byUser) this.rateTouched = true;
    const p = this.player;
    let applied = rate;
    if (p) {
      try {
        applied = nearestRate(rate, p.getAvailablePlaybackRates());
        p.setPlaybackRate(applied);
      } catch {
        /* the rate is kept and applied when playback starts */
        this.needsRate = true;
      }
    }
    set({ rate: applied });
  }

  /** Volume 0 to 100; setting it unmutes. */
  setVolume(volume: number): void {
    const v = Math.max(0, Math.min(100, Math.round(volume)));
    set({ volume: v, muted: v === 0 });
    this.applyVolume();
  }

  setMuted(muted: boolean): void {
    const s = get();
    set({ muted, volume: !muted && s.volume === 0 ? 50 : s.volume });
    this.applyVolume();
  }

  toggleMute(): void {
    this.setMuted(!get().muted);
  }

  setCaptions(on: boolean): void {
    set({ captions: on });
    this.syncCaptions();
  }

  /** Picks a track from the menu (and turns captions on). */
  setCaptionTrack(key: string): void {
    this.pickedKey = key;
    set({ captions: true, captionKey: key, captionCues: null });
    this.syncCaptions();
  }

  /** The tracks come from our server (captions.go), once per video; a failure is a video without tracks. */
  private async loadCaptionTracks(videoId: string, token: number): Promise<void> {
    let tracks: CaptionTrack[] = [];
    try {
      const res = await api.getCaptionTracks(videoId);
      if (!res.unavailable) tracks = res.tracks ?? [];
    } catch {
      /* no tracks */
    }
    if (token !== this.token) return;
    set({ captionTracks: tracks });
    this.syncCaptions();
  }

  /** Brings the layer in line with the setting: our cues when the server could read them, YouTube's own line only when it could not, nothing otherwise. */
  private syncCaptions(): void {
    const s = get();
    const token = this.token;
    if (!s.captions) {
      set({ captionState: 'off', captionCues: null });
      this.applyCaptions();
      return;
    }
    if (s.captionTracks == null || !s.videoId) {
      set({ captionState: 'loading' });
      return;
    }
    const track = pickTrack(s.captionTracks, s.captionKey ?? this.pickedKey, typeof navigator === 'undefined' ? 'en' : navigator.language);
    if (!track) {
      set({ captionState: 'none', captionCues: null });
      sayOnVideo('No captions for this video');
      this.applyCaptions();
      return;
    }
    const key = trackKey(track);
    if (s.captionKey === key && s.captionCues) {
      set({ captionState: 'ours' });
      this.applyCaptions();
      return;
    }
    set({ captionKey: key, captionState: 'loading' });
    this.applyCaptions();
    void api
      .getCaptionCues(s.videoId, track.lang, track.auto)
      .then((res) => (res.unavailable || !res.cues?.length ? null : res.cues))
      .catch(() => null)
      .then((cues) => {
        if (token !== this.token || !get().captions || get().captionKey !== key) return;
        set(cues ? { captionCues: cues, captionState: 'ours' } : { captionCues: null, captionState: 'youtube' });
        this.applyCaptions();
      });
  }

  private applyVolume(): void {
    const p = this.player;
    if (!p) return;
    const { volume, muted } = get();
    try {
      p.setVolume(volume);
      if (muted) p.mute();
      else p.unMute();
    } catch {
      /* not ready; the first PLAYING state applies it */
    }
  }

  /** Captions through the IFrame API's captions module: unloaded is off. */
  private applyCaptions(): void {
    const p = this.player;
    if (!p) return;
    try {
      if (get().captionState === 'youtube') {
        p.loadModule?.('captions');
      } else {
        p.unloadModule?.('captions');
        p.unloadModule?.('cc');
      }
    } catch {
      /* the module is not there for this video */
    }
  }

  /** Play all on or off; `session` plays that list in its order (a playlist) without touching Watch later. */
  setPlayAll(on: boolean, session: Entry[] | null = null): void {
    set({ playAll: on, session: on ? session : null });
  }

  setListenOnly(on: boolean): void {
    set({ listenOnly: on });
    if (on) this.cancelHidePause();
  }

  setFullscreen(on: boolean): void {
    set({ fullscreen: on });
  }

  /** The layer moved to another slot, or to none. A video with nowhere to show pauses, unless it is listen only. */
  setTarget(target: HostTarget): void {
    if (get().target !== target) set({ target });
    this.cancelHidePause();
    if (target === 'none' && get().playing && !get().listenOnly) {
      this.hideTimer = setTimeout(() => {
        this.hideTimer = null;
        if (get().target === 'none' && !get().listenOnly) this.pause();
      }, HIDE_PAUSE_MS);
    }
  }

  private cancelHidePause(): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = null;
  }

  /** Stop and forget the video (the player stays alive, ready for the next). */
  stop(): void {
    this.save();
    const { entry, position } = get();
    this.parked = entry ? { entry, position } : null;
    this.token++;
    this.pending = null;
    this.cancelHidePause();
    try {
      this.player?.stopVideo();
    } catch {
      /* ignore */
    }
    this.stopTimer();
    const { target, playAll, session } = get();
    set({ ...IDLE_VIDEO, ready: !!this.player, target, playAll, session });
  }
}

export const videoEngine = new VideoEngine();
