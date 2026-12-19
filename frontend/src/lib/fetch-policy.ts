/**
 * @file fetch-policy.ts
 * @description The three full-text policies and their names, the same everywhere they are offered (Settings, Reading "Fetch the full page"; Add; Edit feed's labels). Each label maps to the API's value: Feed only is `rss_only` (the feed's own text), On open is `on_demand` (the page is fetched when the story is opened), Always is `always` (every new story is fetched at ingest). A stored value the API does not know reads as Always, the server's default for new feeds (`defaultFetchPolicy`).
 * Used by: settings/sections/ReadingSection, feeds/SubscribeDialog.
 */
import type { ContentFetchPolicy } from '@/types/api';

/** In the order the app lists them: the least fetching first. */
export const FETCH_POLICY_OPTIONS: readonly { value: ContentFetchPolicy; label: string }[] = [
  { value: 'rss_only', label: 'Feed only' },
  { value: 'on_demand', label: 'On open' },
  { value: 'always', label: 'Always' },
];

export function isFetchPolicy(value: unknown): value is ContentFetchPolicy {
  return FETCH_POLICY_OPTIONS.some((o) => o.value === value);
}

/** The policy a stored setting holds; anything else is Always, as on the server. */
export function readFetchPolicy(value: unknown): ContentFetchPolicy {
  return isFetchPolicy(value) ? value : 'always';
}

export function fetchPolicyLabel(policy: ContentFetchPolicy): string {
  return FETCH_POLICY_OPTIONS.find((o) => o.value === policy)?.label ?? policy;
}
