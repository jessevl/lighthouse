/**
 * @file ai-usage.ts
 * @description The words of Settings › Compass, AI use: each Compass function Lighthouse calls in plain words ("text/summary" is "Summaries"), compute time and waits in words, how many failed, and a window's functions as bars (compute per function, largest first, each with its request count). Pure, so the words are tested.
 * Used by: components/settings/sections/CompassUsage.
 */
import type { AiUsageCounters, AiUsageWindow } from '@/types/api';

const FUNCTION_WORDS: Record<string, string> = {
  'text/summary': 'Summaries',
  'text/digest': 'While you were away',
  'text/translate': 'Translations',
  'text/cover': 'Today’s note',
  'text/section': 'Today’s sections',
  'embed/text': 'One story, every source',
  speak: 'Computer voice',
};

/** A function's name in words; one the page does not know keeps its own name. */
export function functionWords(name: string): string {
  return FUNCTION_WORDS[name] ?? name;
}

/** Seconds of compute in words: "40 s", "12 min", "2.5 h". */
export function computeWords(seconds: number): string {
  if (seconds < 90) return `${Math.round(seconds)} s`;
  if (seconds < 90 * 60) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(1)} h`;
}

/** Milliseconds in words: "900 ms", "4.1 s". */
export function msWords(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** How many requests failed, in words ("none failed", "3 failed"): errors and refusals. */
export function failedWords(total: AiUsageCounters): string {
  const failed = (total.errors ?? 0) + (total.rejected ?? 0);
  return failed === 0 ? 'none failed' : `${failed.toLocaleString()} failed`;
}

/** The share of requests answered from Compass's cache, in words ("12 from the cache"). */
export function cachedWords(total: AiUsageCounters): string {
  return `${(total.cached ?? 0).toLocaleString()} from the cache`;
}

/** A window's functions as bars: compute per function, largest first; functions with nothing to show are left out. */
export function usageBars(window: AiUsageWindow | undefined): Array<{ id: string; label: string; value: number; hint: string }> {
  return Object.entries(window?.functions ?? {})
    .filter(([, c]) => (c.requests ?? 0) > 0 || (c.compute_s ?? 0) > 0)
    .map(([name, c]) => ({ id: name, label: functionWords(name), value: c.compute_s ?? 0, hint: `${(c.requests ?? 0).toLocaleString()} ${c.requests === 1 ? 'request' : 'requests'}` }))
    .sort((a, b) => b.value - a.value);
}
