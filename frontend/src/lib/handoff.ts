/**
 * @file handoff.ts
 * @description Handoff between devices. Pushes where this device is in a story to the server (at most every 4 s per story,
 * one more with keepalive when the page hides, nothing while offline), pulls what other devices saved (on start, on focus, every
 * 5 minutes while visible) into story-progress, and decides when a story that opens should offer "Continue from paragraph 14".
 * The rules are pure (shouldOfferHandoff, handoffMessage); the block helpers read the reader DOM.
 * Used by: ArticleReader (the offer, the paragraph), ContinueRow (the pull), story-progress (through its sink).
 */
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/api/client';
import { getEffectiveOfflineStateSnapshot } from '@/hooks/useEffectiveOfflineState';
import { getDevice } from './device';
import {
  STARTED_AT,
  applyRemoteProgress,
  setProgressSink,
  useStoryProgress,
  type ProgressSave,
  type RemoteProgress,
  type StoryProgress,
} from './story-progress';

export const PUSH_EVERY_MS = 4000;
export const PULL_EVERY_MS = 5 * 60 * 1000;
/** A pull is skipped if the last one was this recent (focus and visibility fire together). */
export const PULL_MIN_GAP_MS = 10_000;
/** The other device must be this far ahead of this one. */
export const HANDOFF_MARGIN = 0.05;

// ─── The rules (pure) ─────────────────────────────────────────────

/**
 * Offer the other device's place when it is newer than ours, at least 5 % in, more than 5 % ahead of ours, and not already
 * answered (`handledAt` is the `at` of the remote record the reader last answered).
 */
export function shouldOfferHandoff(local: StoryProgress | null, handledAt?: number): boolean {
  const remote = local?.remote;
  if (!local || !remote) return false;
  if (handledAt !== undefined && handledAt >= remote.at) return false;
  if (remote.fraction < STARTED_AT) return false;
  if (remote.at <= local.updatedAt) return false;
  return remote.fraction > local.fraction + HANDOFF_MARGIN;
}

function clock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "Continue from paragraph 14 · you were reading this on your phone at 08:12" (the day is named if it was not today). */
export function handoffMessage(remote: RemoteProgress, now: number = Date.now()): string {
  const where = remote.paragraph != null ? `paragraph ${remote.paragraph + 1}` : `${Math.round(remote.fraction * 100)} %`;
  const then = new Date(remote.at);
  const sameDay = then.toDateString() === new Date(now).toDateString();
  const yesterday = new Date(now - 86_400_000).toDateString() === then.toDateString();
  const when = sameDay
    ? `at ${clock(remote.at)}`
    : yesterday
      ? `yesterday at ${clock(remote.at)}`
      : `on ${then.getDate()} ${then.toLocaleString('en', { month: 'short' })} at ${clock(remote.at)}`;
  return `Continue from ${where} · you were reading this on ${remote.deviceName} ${when}`;
}

// ─── The reader blocks ───────────────────────────────────────────

const BLOCKS = 'p, h2, h3, h4, li, pre';

/** The paragraphs and headings of the story, in order: what "paragraph 14" counts. */
export function articleBlocks(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  const body = root.querySelector<HTMLElement>('.prose') ?? root;
  return Array.from(body.querySelectorAll<HTMLElement>(BLOCKS)).filter((el) => (el.textContent ?? '').trim().length > 0);
}

/** Index of the first block in view: below the top edge when scrolling, past the left edge when paged. */
export function firstVisibleBlock(root: HTMLElement | null, paged: boolean): number | null {
  if (!root) return null;
  const blocks = articleBlocks(root);
  if (blocks.length === 0) return null;
  const box = root.getBoundingClientRect();
  const index = blocks.findIndex((el) => {
    const r = el.getBoundingClientRect();
    return paged ? r.right > box.left + 4 : r.bottom > box.top + 4;
  });
  return index < 0 ? blocks.length - 1 : index;
}

/** Where block `index` sits in the scroller own coordinates, or null if the story has no such block. */
export function blockPosition(root: HTMLElement | null, index: number): { top: number; left: number } | null {
  if (!root) return null;
  const el = articleBlocks(root)[index];
  if (!el) return null;
  const box = root.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { top: root.scrollTop + (r.top - box.top), left: root.scrollLeft + (r.left - box.left) };
}

// ─── Push ────────────────────────────────────────────────────────

const pending = new Map<string, { save: ProgressSave; timer: number }>();

function send(id: string, keepalive: boolean): void {
  const item = pending.get(id);
  if (!item) return;
  window.clearTimeout(item.timer);
  pending.delete(id);
  if (getEffectiveOfflineStateSnapshot().effectiveOffline) return; // local progress wins later
  const device = getDevice();
  api
    .putEntryProgress(
      id,
      { fraction: item.save.fraction, paragraph: item.save.paragraph, device_id: device.id, device_name: device.name },
      { keepalive },
    )
    .catch(() => {});
}

/** Queue a save: the newest one for a story goes out at most every 4 s. */
export function queuePush(save: ProgressSave): void {
  const waiting = pending.get(save.id);
  if (waiting) {
    waiting.save = save;
    return;
  }
  pending.set(save.id, { save, timer: window.setTimeout(() => send(save.id, false), PUSH_EVERY_MS) });
}

/** Send everything waiting, now, so it leaves with the page. */
export function flushPushes(): void {
  for (const id of Array.from(pending.keys())) send(id, true);
}

// ─── Pull ────────────────────────────────────────────────────────

let since = 0;
let pulling = false;
let lastPullAt = 0;

export async function pullHandoff(now: number = Date.now()): Promise<void> {
  if (pulling || now - lastPullAt < PULL_MIN_GAP_MS) return;
  if (!api.isAuthenticated() || getEffectiveOfflineStateSnapshot().effectiveOffline) return;
  pulling = true;
  lastPullAt = now;
  try {
    const records = await api.getEntryProgress(since, 50);
    if (records.length > 0) {
      since = Math.max(since, ...records.map((r) => r.updated_at));
      applyRemoteProgress(records, getDevice().id);
    }
  } catch {
    /* offline or signed out: the next pull tries again */
  } finally {
    pulling = false;
  }
}

/** Test seam: forget the cursor, the throttle and anything waiting to be sent. */
export function resetHandoff(): void {
  since = 0;
  pulling = false;
  lastPullAt = 0;
  for (const item of pending.values()) window.clearTimeout(item.timer);
  pending.clear();
}

/** Pull on start, on focus, and every 5 minutes while the page is visible. */
export function useHandoffSync(): void {
  useEffect(() => {
    void pullHandoff();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void pullHandoff();
    };
    const timer = window.setInterval(onVisible, PULL_EVERY_MS);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
}

// ─── The offer ───────────────────────────────────────────────────

/** Per story, the `at` of the remote record already answered: the offer shows once per pull. */
const handled = new Map<string, number>();

export interface HandoffOffer {
  remote: RemoteProgress;
  message: string;
}

/** The offer for the open story, or null. `resolve` marks it answered (Continue, Start over or dismiss). */
export function useHandoffOffer(entryId: string): { offer: HandoffOffer | null; resolve: () => void } {
  const progress = useStoryProgress(entryId);
  const [, bump] = useState(0);
  const offer =
    shouldOfferHandoff(progress, handled.get(entryId)) && progress?.remote
      ? { remote: progress.remote, message: handoffMessage(progress.remote) }
      : null;
  const at = progress?.remote?.at;
  const resolve = useCallback(() => {
    if (at !== undefined) handled.set(entryId, at);
    bump((n) => n + 1);
  }, [entryId, at]);
  return { offer, resolve };
}

// ─── Wiring ──────────────────────────────────────────────────────

setProgressSink(queuePush);
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPushes);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPushes();
  });
}
