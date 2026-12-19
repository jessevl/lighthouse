/**
 * @file useCalm.ts
 * @description The title to show for a video: calmed when the Calm titles setting is on (the default), with the original kept for the tooltip.
 * Used by: every Watch view that shows a video title.
 */
import { calmTitle } from '@/lib/calm-title';
import { useSettingsStore } from '@/stores/settings';

export interface ShownTitle {
  text: string;
  /** The original title when it was changed, else undefined. */
  original?: string;
}

export function shownTitle(title: string, calm: boolean): ShownTitle {
  if (!calm) return { text: title };
  const text = calmTitle(title);
  return text !== title.trim() ? { text, original: title.trim() } : { text };
}

export function useShownTitle(title: string): ShownTitle {
  const calm = useSettingsStore((s) => s.calmTitles);
  return shownTitle(title, calm);
}
