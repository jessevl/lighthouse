/**
 * @file coastBoats.ts
 * @description The boats of stories held for tomorrow: at most three, tied at the far end of the jetty, each with a hull band in its feed's hue. The server says which stories are held and their feeds; the list holds the newest holds. Pure.
 *
 * Used by: components/edition/EndPage, components/pictures/scenes/coast.
 */
import type { HueName } from '@frameer/lib/hues';

/** The most boats the jetty holds. */
export const HELD_BOATS_MAX = 3;

export interface HeldBoat {
  id: string;
  hue: HueName;
}

/** The newest holds as boats, oldest first so the first one is tied furthest in. `hueOf` gives the hue of a feed. */
export function heldBoats(held: readonly { id: string; feedId: string }[], hueOf: (feedId: string) => HueName): HeldBoat[] {
  return held.slice(-HELD_BOATS_MAX).map((h) => ({ id: h.id, hue: hueOf(h.feedId) }));
}
