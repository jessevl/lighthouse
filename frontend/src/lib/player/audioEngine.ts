/**
 * @file audioEngine.ts
 * @description The episode engine: one HTMLAudioElement owned by the player. It plays the offline copy when there is one (an object URL from the cache), else the enclosure's address, and reports the position about four times a second, plus every play, pause and the end.
 * Trim silence and voice boost run on that element through Web Audio (lib/player/effects), but only where the page may read the sound: a downloaded copy, the same origin, or a host that answers CORS (probed once with a one-byte range request; the element then loads with crossorigin). Otherwise the episode plays plainly and the status says "unavailable"; it is never silent. A media element can be wired once, so before a source that is not readable the element is let go and a fresh one made (still one at a time). If the audio context will not run, the episode is reloaded without the graph.
 * Used by: components/player/PlayerHost (registers it).
 */
import { getCachedBlob, isAvailableOffline } from '@/lib/offline/blob-cache';
import { pickEnclosure } from './enclosure';
import { useToastsStore } from '@/stores/toasts';
import { report as send } from './api';
import type { PlayerReport } from './types';
import { attach, configure, detach, graphAvailable, hasGraph, running, type Effects } from './effects';
import { flushSaved, setSoundEpisode, setSoundStatus } from './soundStore';

const report = (r: PlayerReport) => send(r, 'episode');
import type { PlayerEngine } from './types';

let audio: HTMLAudioElement | null = null;
let objectUrl: string | null = null;
let token = 0;
let wanted = 1;
let fx: Effects = { trim: false, boost: false };
/** The address the element plays, and whether the page may read its sound. */
let currentUrl: string | null = null;
let currentClean = false;
let currentBlob = false;
/** Set once the audio context refused to run for this episode: plain playback for the rest of it. */
let forcePlain = false;
const corsOk = new Set<string>();
const corsBad = new Set<string>();
let probing: string | null = null;

const sameOrigin = (url: string): boolean => {
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
};

function element(): HTMLAudioElement {
  if (audio) return audio;
  const el = new Audio();
  el.preload = 'auto';
  el.setAttribute('data-testid', 'player-audio');
  const send = (ended = false) =>
    el === audio &&
    report({ position: el.currentTime || 0, duration: Number.isFinite(el.duration) ? el.duration : 0, playing: !el.paused && !el.ended, ended });
  el.addEventListener('timeupdate', () => send());
  el.addEventListener('durationchange', () => send());
  el.addEventListener('play', () => send());
  el.addEventListener('playing', () => send());
  el.addEventListener('pause', () => send());
  el.addEventListener('ended', () => send(true));
  el.addEventListener('error', () => {
    if (el === audio && el.getAttribute('src')) {
      report({ position: el.currentTime || 0, duration: 0, playing: false, ended: false });
      useToastsStore.getState().push({ message: 'This episode could not be played. Check your connection and try again.', durationMs: 5000 });
    }
  });
  audio = el;
  return el;
}

function release(): void {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = null;
}

/** Lets the element go (and its graph): a fresh one is made on the next use. */
function retire(): void {
  detach();
  const old = audio;
  audio = null;
  if (old) {
    old.pause();
    old.removeAttribute('src');
    old.load();
  }
}

/** Sets the source on the element: the right element (a fresh one before a source the page may not read), then the effects. */
function setSource(url: string, startAt: number, blob: boolean): void {
  const clean = blob || sameOrigin(url) || corsOk.has(url);
  if (!clean && hasGraph()) retire();
  const el = element();
  if (!blob && !sameOrigin(url) && corsOk.has(url)) el.crossOrigin = 'anonymous';
  else el.removeAttribute('crossorigin');
  currentUrl = url;
  currentClean = clean;
  currentBlob = blob;
  el.src = url;
  el.volume = 1;
  el.playbackRate = wanted;
  if (startAt > 0) {
    const apply = () => {
      try {
        el.currentTime = startAt;
      } catch {
        /* not seekable yet */
      }
    };
    if (el.readyState >= 1) apply();
    else el.addEventListener('loadedmetadata', apply, { once: true });
  }
  applyFx();
}

/** Brings the effects in line with what is wanted and what the source allows. */
function applyFx(): void {
  const el = audio;
  if (!el) return;
  const wantsFx = fx.trim || fx.boost;
  if (!wantsFx || forcePlain) {
    configure({ trim: false, boost: false }, () => wanted);
    setSoundStatus(wantsFx ? 'unavailable' : 'off');
    return;
  }
  if (!currentClean) {
    setSoundStatus('unavailable');
    void probe(currentUrl);
    return;
  }
  if (!graphAvailable() || !attach(el)) {
    setSoundStatus('unavailable');
    return;
  }
  configure(fx, () => wanted);
  setSoundStatus('on');
  // A context that will not run would make the episode silent: take the graph away.
  el.addEventListener('playing', () => void guard(), { once: true });
  if (!el.paused) void guard();
}

async function guard(): Promise<void> {
  if (!hasGraph() || (await running())) return;
  forcePlain = true;
  reloadHere(false);
}

/** Loads the same source again on a fresh or the same element, where it was, playing if it was. */
function reloadHere(keepGraph: boolean): void {
  const url = currentUrl;
  const el = audio;
  if (!url || !el) return;
  const at = el.currentTime || 0;
  const was = !el.paused;
  const blob = currentBlob;
  if (!keepGraph) retire();
  setSource(url, at, blob);
  if (was) audio?.play().catch(() => undefined);
}

/** One byte over CORS: tells whether the host lets the page read its sound. A yes reloads the episode with crossorigin so the effects can run. */
async function probe(url: string | null): Promise<void> {
  if (!url || probing === url || corsBad.has(url) || corsOk.has(url)) {
    if (url && corsOk.has(url) && !currentClean) reloadHere(true);
    return;
  }
  probing = url;
  const ctl = new AbortController();
  const timeout = setTimeout(() => ctl.abort(), 4000);
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-0' }, mode: 'cors', cache: 'no-store', signal: ctl.signal });
    void res.body?.cancel();
    if (res.ok) corsOk.add(url);
    else corsBad.add(url);
  } catch {
    corsBad.add(url);
  } finally {
    clearTimeout(timeout);
    probing = null;
  }
  if (currentUrl === url && corsOk.has(url) && !currentClean) reloadHere(true);
}

export const audioEngine: PlayerEngine = {
  kind: 'episode',

  load(item, entry, startAt) {
    const el = element();
    const mine = ++token;
    el.pause();
    forcePlain = false;
    setSoundEpisode(entry?.id ?? item.entry_id);
    // The old copy is let go only after the new source is set.
    const old = objectUrl;
    objectUrl = null;
    const drop = () => {
      if (old) URL.revokeObjectURL(old);
    };
    const enclosure = pickEnclosure(entry);
    if (!enclosure) return;
    // The address at once (a play right after load must not wait); a saved copy replaces it a moment later when it is not far in.
    if (isAvailableOffline('podcast', String(enclosure.id))) {
      return getCachedBlob(`/offline/podcasts/${enclosure.id}`)
        .then(async (res) => {
          if (mine !== token) return;
          if (res) {
            const blob = await res.blob();
            if (mine !== token) return;
            objectUrl = URL.createObjectURL(blob);
            setSource(objectUrl, startAt, true);
            drop();
            return;
          }
          setSource(enclosure.url, startAt, false);
          drop();
        })
        .catch(() => {
          // The saved copy would not open: the address is the fallback.
          if (mine !== token) return;
          setSource(enclosure.url, startAt, false);
          drop();
        });
    }
    setSource(enclosure.url, startAt, false);
    drop();
  },

  play() {
    const el = element();
    if (!el.getAttribute('src')) return;
    el.volume = 1;
    el.play().catch((error: unknown) => {
      // The browser refused to start by itself (no gesture yet): stay paused, the play button starts it.
      if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'AbortError')) {
        report({ position: el.currentTime || 0, duration: Number.isFinite(el.duration) ? el.duration : 0, playing: false, ended: false });
      }
    });
  },

  pause() {
    element().pause();
  },

  seek(sec) {
    const el = element();
    if (!el.getAttribute('src')) return;
    try {
      el.currentTime = Math.max(0, sec);
    } catch {
      /* not seekable yet */
    }
  },

  setRate(rate) {
    wanted = rate;
    const el = element();
    el.defaultPlaybackRate = rate;
    el.playbackRate = rate;
    el.preservesPitch = true;
  },

  setEffects(next) {
    fx = next;
    if (audio?.getAttribute('src')) applyFx();
    else setSoundStatus(next.trim || next.boost ? 'on' : 'off');
  },

  setVolume(volume) {
    element().volume = Math.max(0, Math.min(1, volume));
  },

  stop() {
    token++;
    flushSaved();
    setSoundStatus('off');
    if (!audio) return;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    release();
    audio.playbackRate = wanted;
  },
};
