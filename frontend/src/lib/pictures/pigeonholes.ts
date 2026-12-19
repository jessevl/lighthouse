/**
 * @file pigeonholes.ts
 * @description What the pigeonholes show: one cubby for each folder in the server's order, three columns by up to three rows (the first nine folders; the legend says "and N more" for the rest), one envelope for each site in the folder (five at most) in the folder's colour. When a folder gains a site, the event names its cubby so an envelope can fly in. Pure: folders, feeds and a hue lookup come in, a plain model comes out.
 *
 * Used by: components/feeds/PigeonholeBand and components/pictures/scenes/pigeonholes.
 */
import type { HueName } from '@frameer/lib/hues';
import type { Category, Feed } from '@/types/api';

export const COLUMNS = 3;
export const MAX_CUBBIES = 9;
export const MAX_ENVELOPES = 5;

export interface Cubby {
  id: string;
  name: string;
  hue: HueName;
  /** Sites in the folder (all of them, not capped). */
  sites: number;
  /** Envelopes drawn: the sites, at most `MAX_ENVELOPES`. */
  envelopes: number;
}

export interface PigeonholeModel {
  cubbies: readonly Cubby[];
  /** Folders beyond the nine cubbies. */
  more: number;
  /** All sites in all folders. */
  totalSites: number;
  /** Rows the cabinet has, 1 to 3. */
  rows: number;
}

/** Folder ids in server order: a folder with no position sorts last, then by title (as the Feeds view lists them). */
function inOrder(categories: readonly Category[]): Category[] {
  return [...categories].sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
}

export function pigeonholeModel(categories: readonly Category[], feeds: readonly Pick<Feed, 'category'>[], hueOf: (folderId: string) => HueName): PigeonholeModel {
  const ordered = inOrder(categories);
  const sites = new Map<string, number>();
  for (const f of feeds) if (f.category) sites.set(f.category.id, (sites.get(f.category.id) ?? 0) + 1);
  const cubbies = ordered.slice(0, MAX_CUBBIES).map((c) => {
    const n = sites.get(c.id) ?? 0;
    return { id: c.id, name: c.title, hue: hueOf(c.id), sites: n, envelopes: Math.min(MAX_ENVELOPES, n) };
  });
  return {
    cubbies,
    more: Math.max(0, ordered.length - MAX_CUBBIES),
    totalSites: ordered.reduce((sum, c) => sum + (sites.get(c.id) ?? 0), 0),
    rows: Math.min(3, Math.max(1, Math.ceil(cubbies.length / COLUMNS))),
  };
}

/** The cubby an envelope flies into: the first folder whose sites rose since the last model (-1 for none). A folder that is new, or a first model, flies nothing. */
export function pigeonholeEvent(prev: PigeonholeModel, next: PigeonholeModel): number {
  return next.cubbies.findIndex((c) => {
    const before = prev.cubbies.find((p) => p.id === c.id);
    return before !== undefined && c.sites > before.sites && c.envelopes > before.envelopes;
  });
}
