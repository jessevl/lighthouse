/**
 * @file lead.ts
 * @description Picks the lead block of a Feeds list arranged as a front page: the freshest stories that have a picture, the first one large and the rest as minis. A list of fewer than LEAD_MIN_STORIES stories has no lead (it would be all lead).
 * Pure. Used by: lib/arrange, components/entries/EntryList.
 */

/** The large card and up to three minis on a wide stage. */
export const LEAD_COUNT = 4;
/** The List layout leads with one larger row (a thumbnail, a bigger title), not a hero card; the phone's List and the list beside an open story have none. */
export const LIST_LEAD_COUNT = 1;
/** A list needs this many stories before one is lifted into a lead. */
export const LEAD_MIN_STORIES = 4;

/** The `count` freshest items for which `hasPicture` holds, newest first. Fewer when fewer qualify. */
export function pickLead<T extends { published_at: string }>(items: T[], hasPicture: (item: T) => boolean, count = LEAD_COUNT): T[] {
  const newestFirst = items
    .map((item, index) => ({ item, index, time: Date.parse(item.published_at) || 0 }))
    .sort((a, b) => b.time - a.time || a.index - b.index);
  const picked: T[] = [];
  for (const { item } of newestFirst) {
    if (picked.length >= count) break;
    if (hasPicture(item)) picked.push(item);
  }
  return picked;
}

/** The lead of a list: nothing for a short list or a count of 0, else pickLead. */
export function chooseLead<T extends { published_at: string }>(items: T[], hasPicture: (item: T) => boolean, count: number): T[] {
  if (count <= 0 || items.length < LEAD_MIN_STORIES) return [];
  return pickLead(items, hasPicture, count);
}

/** The list below the lead: the same items minus the lead (by identity), order kept. */
export function withoutLead<T>(items: T[], lead: T[]): T[] {
  if (lead.length === 0) return items;
  const taken = new Set(lead);
  return items.filter((item) => !taken.has(item));
}
