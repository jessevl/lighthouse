/**
 * @file arrange.ts
 * @description How a Feeds list is arranged (View menu, Arrange): **Front page** lifts a lead out on top and sets the rest under time headers (lib/group-by-time); **Plain list** is one run of rows. The list draws the arrangement and the route walks its `order` with J and K, so the two never disagree: the lead first, then the groups top to bottom.
 * The lead is decided by the list (it depends on the stage) and handed in as ids; while a story is open the list is narrow and has no lead (the ids are empty), so the stories sit in their time groups and J and K walk that order.
 * Pure. Used by: components/entries/EntryList, routes/_app (J and K).
 */
import { groupByTime, runsOldestFirst, sinceLabel } from './group-by-time';
import { chooseLead } from './lead';
import type { ListGroup } from './list-layout';
import type { Arrange } from '@/stores/settings';

export type { Arrange };

/** The header of the lead when it is drawn as rows (beside an open story). */
export interface Arrangement<T> {
  /** The stories lifted out on top, in their order; empty for a plain list. */
  lead: T[];
  /** The rest, under their time headers; one unlabelled group for a plain list. */
  groups: ListGroup<T>[];
  /** Every story in the order the list shows them and J and K walk: the lead, then the groups. */
  order: T[];
}

/** The lead a front page would lift out: `count` freshest stories with a picture, none for a short list or one that runs oldest first. */
export function frontLead<T extends { id: string; published_at: string }>(items: T[], count: number, hasPicture: (item: T) => boolean): string[] {
  if (runsOldestFirst(items)) return [];
  return chooseLead(items, hasPicture, count).map((item) => item.id);
}

export function arrangeStories<T extends { id: string; published_at: string }>(items: T[], arrange: Arrange, leadIds: readonly string[], now: Date = new Date()): Arrangement<T> {
  if (arrange === 'plain') return { lead: [], groups: [{ key: 'all', items }], order: items };
  const byId = new Map(items.map((item) => [item.id, item] as const));
  const lead = leadIds.flatMap((id) => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
  const taken = new Set(lead.map((item) => item.id));
  const rest = taken.size > 0 ? items.filter((item) => !taken.has(item.id)) : items;
  const groups = groupByTime(rest, now).map<ListGroup<T>>((g) => ({
    key: g.id,
    label: g.label,
    sub: g.since ? sinceLabel(g.since) : undefined,
    items: g.items,
  }));
  return { lead, groups, order: [...lead, ...groups.flatMap((g) => g.items)] };
}
