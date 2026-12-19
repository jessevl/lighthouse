/**
 * @file showRules.ts
 * @description A small cache of each show's rules (feed_media), so starting an episode never waits for the network: the player prefetches the shows at the top of Up next and applies a rule that arrives late. A failed fetch is retried after a minute.
 * Used by: lib/player/controller, lib/player/downloads.
 */
import { api } from '@/api/client';
import type { FeedMediaRules } from '@/types/api';

const cache = new Map<string, FeedMediaRules>();
const inflight = new Map<string, Promise<FeedMediaRules | null>>();
const failedAt = new Map<string, number>();
const RETRY_MS = 60_000;

export function cachedRules(feedId: string | null | undefined): FeedMediaRules | null {
  return feedId != null ? (cache.get(feedId) ?? null) : null;
}

/** Put rules the app already has (Settings changed them) in the cache. */
export function setCachedRules(feedId: string, rules: FeedMediaRules): void {
  cache.set(feedId, rules);
}

export function loadRules(feedId: string | null | undefined): Promise<FeedMediaRules | null> {
  if (feedId == null) return Promise.resolve(null);
  const hit = cache.get(feedId);
  if (hit) return Promise.resolve(hit);
  const failed = failedAt.get(feedId);
  if (failed && Date.now() - failed < RETRY_MS) return Promise.resolve(null);
  const pending = inflight.get(feedId);
  if (pending) return pending;
  const request = api
    .getFeedMedia(feedId)
    .then((rules) => {
      cache.set(feedId, rules);
      return rules;
    })
    .catch(() => {
      failedAt.set(feedId, Date.now());
      return null;
    })
    .finally(() => inflight.delete(feedId));
  inflight.set(feedId, request);
  return request;
}

/** Test hook. */
export function resetRulesCache(): void {
  cache.clear();
  inflight.clear();
  failedAt.clear();
}
