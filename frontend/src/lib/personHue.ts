/**
 * @file personHue.ts
 * @description One hue per person, from their id, so their avatar looks the same on every screen (the rail's account button, Settings › Account and People).
 * Used by: components/shell/AccountMenu, components/settings/sections/AccountSection and PeopleSection.
 */
import { HUE_NAMES, type HueName } from '@frameer/lib/hues';

export function personHue(id: string): HueName {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HUE_NAMES[h % HUE_NAMES.length];
}
