/**
 * @file looks.ts
 * @description How the phone draws a page's stories, chosen from the stories themselves so each page gets the look that suits it. Pure.
 * - `filled`: the picture fills the tile and the text sits on it, under a scrim. Only for a photo (not a screenshot or a drawing, which carry words and fine lines of their own) that is big enough to lead, under a headline short enough to leave most of the picture clear.
 * - `card`: the picture on top, the headline and excerpt under it on paper. Everything else with a picture.
 * A whole page agrees: a Mosaic is filled only when its lead and at least three of its four tiles can be; a Duo only when both can, so a pair reads as a pair. A tile that cannot be filled on a filled page is drawn as a card. On a Lead and three page whose lead is filled, the one-row stories become filled strips only when every one of them can be; else they stay rows.
 * The one-row rows (a thumbnail beside the text) and the Briefing's list are not looks: they follow from the slot's size and the template.
 * Used by: components/edition/templates (Mosaic, Duo, LeadThree).
 */
import type { SlotRole, StoryCard } from './types';

export type Look = 'filled' | 'card';

/** The longest headline set on a picture, by role: about four lines on a full-width lead, three on a half-width tile. */
export const FILLED_TITLE_MAX: Partial<Record<SlotRole, number>> = { lead: 90, side: 90, tile: 60 };

/** The longest headline on a one-row strip: two lines across the phone. */
export const STRIP_TITLE_MAX = 75;

/** A picture that is likely a screenshot or a drawing: its name says so, or it is a PNG. */
const NOT_A_PHOTO = /screen[-_ ]?shot|screen[-_ ]?cap|\.png(\?|$)/i;

/** The story can be drawn filled in a slot of `role`. */
export function canFill(card: StoryCard, role: SlotRole): boolean {
  const max = FILLED_TITLE_MAX[role] ?? 0;
  return !!card.picture && card.strongPicture && !NOT_A_PHOTO.test(card.picture) && card.title.trim().length <= max;
}

/** A Mosaic's look: its lead (first) and at least three of its four tiles can be filled. */
export function mosaicLook(cards: readonly StoryCard[]): Look {
  const [lead, ...tiles] = cards;
  if (!lead || !canFill(lead, 'lead')) return 'card';
  return tiles.filter((c) => canFill(c, 'tile')).length >= 3 ? 'filled' : 'card';
}

/** A Duo's look: both stories can be filled. */
export function duoLook(cards: readonly StoryCard[]): Look {
  return cards.length === 2 && cards.every((c) => canFill(c, 'lead')) ? 'filled' : 'card';
}

/** A lead's look on a Lead and three page. */
export function leadLook(card: StoryCard): Look {
  return canFill(card, 'lead') ? 'filled' : 'card';
}

/** A Lead and three page's sides: filled strips when its lead is filled and every side is a photo under a two-line headline, else rows. */
export function stripLook(lead: StoryCard, sides: readonly StoryCard[]): Look {
  if (leadLook(lead) !== 'filled' || sides.length === 0) return 'card';
  return sides.every((c) => canFill(c, 'side') && c.title.trim().length <= STRIP_TITLE_MAX) ? 'filled' : 'card';
}
