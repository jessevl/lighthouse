/**
 * @file engine.ts
 * @description Live TV: the one `<video>` element that plays a channel, and its state (`useTvStore`). The element is
 * made once and lives in TvHost's fixed layer, which lies over the TV page's screen or the floating window
 * (`[data-tv-slot]`), so it never moves in the DOM (a moved media element pauses). It plays the channel's HLS
 * playlists natively (lib/tv/lineup playsHls); when one fails it moves on to the next, and a channel whose streams all
 * fail says so.
 * Live TV has no queue, position, chapters or sleep timer of the player's, so it is not one of the player's kinds
 * (lib/player): it keeps the rule that one thing plays at a time on its own. Tuning in stops what the player plays,
 * and anything the player starts (an episode, a story, a YouTube video) stops the TV.
 * What it does besides: the sound comes up gently on every tune (a short fade from silence to the volume); the
 * volume, mute, favourites, last channel, lights, captions and view are kept on the device (lib/tv/prefs); the
 * channel before this one is kept for Back; channel numbers can be typed (two digits wait a moment for a third);
 * a sleep timer (15, 30 or 60 minutes, or the end of the programme on now) fades the sound out over its last 20
 * seconds and turns the TV off; captions show when the stream carries them and they are asked for; the picture can go
 * full screen (the phone turns to landscape) or into the system's own picture-in-picture window; the system's media
 * controls (lock screen, keyboard media keys) show the channel and what is on, and their next and previous change
 * channel. A channel whose streams all fail is noted for the visit (`unplayable`: off air, or in a form this
 * browser's own HLS player cannot read); its tile says so and zapping passes it by until it plays again. Short notes for what a key did ("Volume 60%", "Sleep in 30 min") go to `toast` for the picture to show.
 * It also keeps the lineup (GET /v1/tv/channels, less what this browser cannot decode: lib/tv/lineup playableHere) and the programme guide (GET /v1/tv/guide, asked again every 30
 * minutes while TV is open).
 * Used by: components/tv (TvView, TvHost, TvOverlay, TvFloat, TvGuideGrid, TvAmbient).
 */
import { create } from 'zustand';
import { api } from '@/api/client';
import { dismissPlayer } from '@/lib/player/api';
import { usePlayerStore } from '@/lib/player/store';
import { useVideoLayout } from '@/lib/youtube/layout';
import type { TvChannel, TvGuide, TvListing } from '@/types/api';
import { nowNext } from './guide';
import { byNumber, numbersOf, playableHere, zap } from './lineup';
import { readPrefs, writePrefs, type TvPrefs } from './prefs';

export type SleepChoice = 15 | 30 | 60 | 'programme';

export interface TvState {
  listing: TvListing | null;
  /** The programme guide, when it could be fetched (TV works without it). */
  guide: TvGuide | null;
  /** When the guide was asked for last (ms). */
  guideAt: number;
  loading: boolean;
  /** The lineup could not be fetched. */
  error: string | null;
  /** The channel tuned to, or null. */
  channel: TvChannel | null;
  /** The channel before it (Back), by id. */
  previous: string | null;
  /** Which of the channel's streams plays. */
  stream: number;
  playing: boolean;
  /** Tuning in or buffering. */
  waiting: boolean;
  muted: boolean;
  /** The volume asked for, 0 to 1 (the element's own may be lower while the sound fades in or out). */
  volume: number;
  /** Every stream of the channel failed. */
  failed: boolean;
  /** The slot the picture is laid over (TvHost). */
  target: 'stage' | 'float' | 'none';
  favourites: string[];
  /** The channel watched last on this device, offered again when TV opens. */
  last: string | null;
  /** The page around the screen is dimmed. */
  /** Captions are wanted; `hasCaptions` is whether the stream on carries any. */
  captions: boolean;
  hasCaptions: boolean;
  view: 'channels' | 'guide';
  /** The sleep timer: when it turns the TV off, and what was chosen. */
  sleep: { at: number; choice: SleepChoice } | null;
  /** The TV was turned off by the sleep timer (the page says so and offers it again). */
  slept: TvChannel | null;
  fullscreen: boolean;
  /** In the system's picture-in-picture window. */
  pip: boolean;
  /** Digits typed so far for a channel number. */
  typed: string;
  /** A short note for the picture, and when it was made. */
  toast: { text: string; at: number } | null;
  /** The TV page is on screen (keys and full screen follow it). */
  onPage: boolean;
  /** Channels that did not play in this browser this visit (their tiles say so; zapping passes them by). */
  unplayable: string[];
}

/** How often the guide is asked for again while TV is open. */
export const GUIDE_EVERY_MS = 30 * 60_000;
/** How long the sound takes to come up on a tune, and to fade at the end of a sleep timer. */
export const FADE_IN_MS = 900;
export const SLEEP_FADE_MS = 20_000;
const TYPE_WAIT_MS = 1400;

const IDLE: Pick<TvState, 'channel' | 'stream' | 'playing' | 'waiting' | 'failed' | 'hasCaptions' | 'sleep' | 'pip'> = {
  channel: null,
  stream: 0,
  playing: false,
  waiting: false,
  failed: false,
  hasCaptions: false,
  sleep: null,
  pip: false,
};

const prefs = readPrefs();

export const useTvStore = create<TvState>(() => ({
  listing: null,
  guide: null,
  guideAt: 0,
  loading: false,
  error: null,
  previous: null,
  muted: prefs.muted,
  volume: prefs.volume,
  target: 'none',
  favourites: prefs.favourites,
  last: prefs.last,
  captions: prefs.captions,
  view: prefs.view,
  slept: null,
  fullscreen: false,
  typed: '',
  toast: null,
  onPage: false,
  unplayable: [],
  ...IDLE,
}));

const set = useTvStore.setState;
const get = useTvStore.getState;

// The choices kept on the device are written whenever one changes.
useTvStore.subscribe((s, prev) => {
  if (s.volume === prev.volume && s.muted === prev.muted && s.favourites === prev.favourites && s.last === prev.last && s.captions === prev.captions && s.view === prev.view) return;
  const p: TvPrefs = { volume: s.volume, muted: s.muted, favourites: s.favourites, last: s.last, captions: s.captions, view: s.view };
  writePrefs(p);
});

const pct = (v: number) => `${Math.round(v * 100)}%`;

class TvEngine {
  private el: HTMLVideoElement | null = null;
  private fade = 0;
  private fadeIn = false;
  private typeTimer = 0;
  private sleepTimer = 0;

  /** The element, made once; TvHost puts it in its layer. */
  element(): HTMLVideoElement {
    if (this.el) return this.el;
    const el = document.createElement('video');
    el.playsInline = true;
    el.preload = 'none';
    el.className = 'tv-video';
    el.muted = get().muted;
    el.volume = get().volume;
    el.addEventListener('playing', () => {
      const id = get().channel?.id;
      set({ playing: true, waiting: false, failed: false, slept: null, unplayable: id ? get().unplayable.filter((u) => u !== id) : get().unplayable });
      if (this.fadeIn) {
        this.fadeIn = false;
        this.rampTo(get().volume, FADE_IN_MS);
      }
      this.session();
    });
    el.addEventListener('pause', () => {
      set({ playing: false });
      this.session();
    });
    el.addEventListener('waiting', () => set({ waiting: true }));
    el.addEventListener('canplay', () => set({ waiting: false }));
    el.addEventListener('volumechange', () => {
      if (get().muted !== el.muted) set({ muted: el.muted });
    });
    el.addEventListener('error', () => this.nextStream());
    el.addEventListener('loadedmetadata', () => this.applyCaptions());
    el.textTracks?.addEventListener?.('addtrack', () => this.applyCaptions());
    el.addEventListener('enterpictureinpicture', () => set({ pip: true }));
    el.addEventListener('leavepictureinpicture', () => set({ pip: false }));
    document.addEventListener('fullscreenchange', () => {
      const root = document.querySelector('[data-tv-host]');
      const full = !!root && document.fullscreenElement === root;
      set({ fullscreen: full });
      // A phone turns to landscape for full screen, and back after.
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      if (full && window.matchMedia?.('(pointer: coarse)').matches) void orientation?.lock?.('landscape').catch(() => undefined);
      else if (!full) orientation?.unlock?.();
    });
    this.el = el;
    return el;
  }

  /** Fetches the lineup once (again after an error). */
  async load(): Promise<void> {
    const s = get();
    if (s.loading || s.listing) return;
    set({ loading: true, error: null });
    try {
      const listing = await api.getTvChannels();
      const probe = document.createElement('video');
      set({ listing: playableHere(listing, (t) => probe.canPlayType(t)), loading: false });
    } catch (e) {
      set({ loading: false, error: e instanceof Error && e.message ? e.message : 'The channel list could not be fetched right now' });
    }
  }

  /** Fetches the guide, again once it is half an hour old; a failure leaves the channels without programmes. */
  async loadGuide(now: number = Date.now()): Promise<void> {
    if (now - get().guideAt < GUIDE_EVERY_MS) return;
    set({ guideAt: now });
    try {
      set({ guide: await api.getTvGuide() });
    } catch {
      set({ guideAt: 0 });
    }
  }

  /** Tunes in to a channel and plays it; what the player plays stops. The sound comes up from silence. */
  tune(channel: TvChannel): void {
    if (!channel.streams.length) return;
    if (usePlayerStore.getState().item) dismissPlayer();
    const before = get().channel;
    set({
      channel,
      previous: before && before.id !== channel.id ? before.id : get().previous,
      last: channel.id,
      stream: 0,
      failed: false,
      waiting: true,
      slept: null,
      hasCaptions: false,
      typed: '',
    });
    this.start(channel.streams[0]);
  }

  private start(url: string): void {
    const el = this.element();
    window.clearInterval(this.fade);
    this.fadeIn = !el.muted;
    if (this.fadeIn) el.volume = 0;
    el.src = url;
    // Autoplay with sound refused (no gesture yet): the picture waits for Play. Older engines return no promise.
    void Promise.resolve(el.play()).catch(() => {
      this.fadeIn = false;
      el.volume = get().volume;
      set({ playing: false, waiting: false });
    });
  }

  /** Moves the element's volume to `to` over `ms` (the asked-for volume does not change). */
  private rampTo(to: number, ms: number): void {
    const el = this.el;
    if (!el) return;
    window.clearInterval(this.fade);
    const from = el.volume;
    const start = Date.now();
    this.fade = window.setInterval(() => {
      const k = Math.min(1, (Date.now() - start) / ms);
      el.volume = Math.max(0, Math.min(1, from + (to - from) * k));
      if (k >= 1) window.clearInterval(this.fade);
    }, 40);
  }

  /** The playing stream failed: the next one, or the channel is off air. */
  private nextStream(): void {
    const { channel, stream } = get();
    if (!channel || !this.el?.getAttribute('src')) return;
    const next = stream + 1;
    if (next < channel.streams.length) {
      set({ stream: next, waiting: true });
      this.start(channel.streams[next]);
      return;
    }
    set({ playing: false, waiting: false, failed: true, unplayable: get().unplayable.includes(channel.id) ? get().unplayable : [...get().unplayable, channel.id] });
  }

  /** The next or previous channel in number order, passing by those that did not play here. */
  zap(step: 1 | -1): void {
    const { listing, channel, unplayable } = get();
    if (!listing) return;
    const skip = new Set(unplayable.filter((id) => id !== channel?.id));
    const to = zap(
      listing.channels.filter((c) => !skip.has(c.id)),
      channel?.id ?? null,
      step,
    );
    if (to) this.tune(to);
  }

  /** Back to the channel before this one. */
  recall(): void {
    const { listing, previous } = get();
    const to = listing?.channels.find((c) => c.id === previous);
    if (to) this.tune(to);
    else this.say('No channel before this one');
  }

  /** A digit typed for a channel number: tunes once the number is whole (or after a moment). */
  typeDigit(d: string): void {
    const { listing, typed } = get();
    if (!listing || !/^\d$/.test(d)) return;
    const count = listing.channels.length;
    const next = (typed + d).replace(/^0+/, '');
    if (!next) return;
    window.clearTimeout(this.typeTimer);
    const whole = next.length >= String(count).length || Number(next) * 10 > count;
    if (whole) {
      this.tuneNumber(Number(next));
      return;
    }
    set({ typed: next });
    this.typeTimer = window.setTimeout(() => this.tuneNumber(Number(get().typed)), TYPE_WAIT_MS);
  }

  private tuneNumber(n: number): void {
    window.clearTimeout(this.typeTimer);
    const listing = get().listing;
    set({ typed: '' });
    const to = listing ? byNumber(listing.channels, n) : null;
    if (to) this.tune(to);
    else this.say(`No channel ${n}`);
  }

  /** The channel's number, 1 up in shelf order. */
  numberOf(id: string | undefined): number | null {
    const listing = get().listing;
    if (!listing || !id) return null;
    return numbersOf(listing.channels).get(id) ?? null;
  }

  toggle(): void {
    const { channel, playing } = get();
    if (!channel) return;
    if (playing) this.el?.pause();
    else if (get().failed) this.tune(channel);
    else {
      if (usePlayerStore.getState().item) dismissPlayer();
      // A live stream resumes at the live edge, not where it was paused.
      if (this.el && Number.isFinite(this.el.duration) === false && this.el.seekable.length) this.el.currentTime = this.el.seekable.end(this.el.seekable.length - 1);
      if (this.el) void Promise.resolve(this.el.play()).catch(() => undefined);
    }
  }

  toggleMute(): void {
    const el = this.element();
    el.muted = !el.muted;
    set({ muted: el.muted });
    if (!el.muted && el.volume === 0) el.volume = get().volume || 0.5;
    this.say(el.muted ? 'Sound off' : `Volume ${pct(get().volume)}`);
  }

  /** Sets the volume (0 to 1); a volume above nothing unmutes. */
  setVolume(v: number, quiet = false): void {
    const el = this.element();
    const volume = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
    window.clearInterval(this.fade);
    el.volume = volume;
    if (volume > 0 && el.muted) el.muted = false;
    set({ volume, muted: el.muted });
    if (!quiet) this.say(volume === 0 ? 'Sound off' : `Volume ${pct(volume)}`);
  }

  nudgeVolume(step: number): void {
    const s = get();
    this.setVolume((s.muted ? 0 : s.volume) + step);
  }

  isFavourite(id: string | undefined): boolean {
    return !!id && get().favourites.includes(id);
  }

  toggleFavourite(channel: TvChannel | null = get().channel): void {
    if (!channel) return;
    const favs = get().favourites;
    const on = favs.includes(channel.id);
    set({ favourites: on ? favs.filter((f) => f !== channel.id) : [...favs, channel.id] });
    this.say(on ? `${channel.name} is no longer a favourite` : `${channel.name} is a favourite`);
  }

  /** The lights are the Watch page's, shared with the video page (lib/youtube/layout). */
  toggleLights(): void {
    useVideoLayout.getState().toggleLights();
    this.say(useVideoLayout.getState().lights ? 'Lights down' : 'Lights up');
  }

  setView(view: TvState['view']): void {
    set({ view });
  }

  toggleCaptions(): void {
    const captions = !get().captions;
    set({ captions });
    this.applyCaptions();
    this.say(!get().hasCaptions ? 'No captions on this channel' : captions ? 'Captions on' : 'Captions off');
  }

  /** Shows the stream's first captions (or subtitles) when they are wanted, and notes whether it has any. */
  private applyCaptions(): void {
    const tracks = Array.from(this.el?.textTracks ?? []).filter((t) => t.kind === 'captions' || t.kind === 'subtitles');
    tracks.forEach((t, i) => {
      t.mode = get().captions && i === 0 ? 'showing' : 'hidden';
    });
    if (get().hasCaptions !== tracks.length > 0) set({ hasCaptions: tracks.length > 0 });
  }

  /** Sets the sleep timer (null turns it off); the end of the programme needs a guide with something on now. */
  setSleep(choice: SleepChoice | null, now: number = Date.now()): void {
    window.clearInterval(this.sleepTimer);
    if (choice === null) {
      set({ sleep: null });
      if (this.el && get().playing) this.rampTo(get().volume, 600);
      this.say('Sleep timer off');
      return;
    }
    let at: number;
    if (choice === 'programme') {
      const { channel, guide } = get();
      const on = nowNext(channel ? guide?.programmes[channel.id] : undefined, now).now;
      if (!on) {
        this.say('No programme end to sleep at');
        return;
      }
      at = on.stop;
    } else at = now + choice * 60_000;
    set({ sleep: { at, choice } });
    this.say(choice === 'programme' ? 'Sleep at the end of this programme' : `Sleep in ${choice} min`);
    this.sleepTimer = window.setInterval(() => this.sleepTick(), 1000);
  }

  /** Off, 15, 30, 60, the end of the programme, off again (the S key). */
  cycleSleep(): void {
    const order: (SleepChoice | null)[] = [15, 30, 60, 'programme', null];
    const cur = get().sleep?.choice ?? null;
    const next = order[(order.indexOf(cur) + 1) % order.length];
    this.setSleep(next);
  }

  private sleepTick(now: number = Date.now()): void {
    const s = get();
    if (!s.sleep) {
      window.clearInterval(this.sleepTimer);
      return;
    }
    const left = s.sleep.at - now;
    if (left <= 0) {
      window.clearInterval(this.sleepTimer);
      const channel = s.channel;
      this.stop();
      set({ slept: channel });
      return;
    }
    if (left <= SLEEP_FADE_MS && this.el && !this.el.muted) {
      window.clearInterval(this.fade);
      this.el.volume = Math.max(0, s.volume * (left / SLEEP_FADE_MS));
    }
  }

  /** A short note for the picture. */
  say(text: string): void {
    set({ toast: { text, at: Date.now() } });
  }

  /** Stops and forgets the channel: the floating window goes. */
  stop(): void {
    window.clearInterval(this.fade);
    window.clearInterval(this.sleepTimer);
    window.clearTimeout(this.typeTimer);
    if (this.el) {
      this.el.pause();
      this.el.removeAttribute('src');
      this.el.load();
      this.el.volume = get().volume;
      if (typeof document !== 'undefined' && document.pictureInPictureElement === this.el) void document.exitPictureInPicture().catch(() => undefined);
    }
    set({ ...IDLE, typed: '' });
    this.session();
  }

  /** Full screen for TvHost's layer, which holds the picture and its controls. */
  toggleFullscreen(): void {
    const root = document.querySelector<HTMLElement>('[data-tv-host]');
    if (!root) return;
    if (document.fullscreenElement === root) void document.exitFullscreen().catch(() => undefined);
    else void root.requestFullscreen?.().catch(() => undefined);
  }

  /** Whether the system's picture-in-picture window can be used here. */
  canPip(): boolean {
    return typeof document !== 'undefined' && document.pictureInPictureEnabled === true;
  }

  togglePip(): void {
    const el = this.el;
    if (!el || !this.canPip()) return;
    if (document.pictureInPictureElement === el) void document.exitPictureInPicture().catch(() => undefined);
    else void el.requestPictureInPicture().catch(() => undefined);
  }

  setTarget(target: TvState['target']): void {
    if (get().target !== target) set({ target });
  }

  setOnPage(onPage: boolean): void {
    if (get().onPage !== onPage) set({ onPage });
  }

  /** The system's media controls: the channel and what is on, play and pause, next and previous channel. */
  session(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const ms = navigator.mediaSession;
    const { channel, guide, playing } = get();
    const actions: [MediaSessionAction, MediaSessionActionHandler | null][] = channel
      ? [
          ['play', () => this.toggle()],
          ['pause', () => this.el?.pause()],
          ['nexttrack', () => this.zap(1)],
          ['previoustrack', () => this.zap(-1)],
        ]
      : [
          ['play', null],
          ['pause', null],
          ['nexttrack', null],
          ['previoustrack', null],
        ];
    for (const [action, handler] of actions) {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Not every action is known everywhere.
      }
    }
    if (!channel) {
      ms.metadata = null;
      ms.playbackState = 'none';
      return;
    }
    const on = nowNext(guide?.programmes[channel.id], Date.now()).now;
    const logo = channel.logo || guide?.logos?.[channel.id];
    ms.metadata = new MediaMetadata({ title: on?.title ?? channel.name, artist: channel.name, album: 'Live broadcasts', artwork: logo ? [{ src: logo }] : [] });
    ms.playbackState = playing ? 'playing' : 'paused';
  }
}

export const tvEngine = new TvEngine();

// One thing plays at a time: whatever the player starts stops the TV.
usePlayerStore.subscribe((s, prev) => {
  if (s.playing && !prev.playing && get().channel) tvEngine.stop();
});
