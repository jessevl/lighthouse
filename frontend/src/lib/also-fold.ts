/**
 * @file also-fold.ts
 * @description One story, every source: stories from other feeds that tell the same news (the server groups them by
 * the similarity of their title and lead, `entry.also`) fold into the first of them in the list; the others leave the
 * list and the row says "Also in NOS, BBC". No machine text is involved, so no AI mark. The fold is undone on this
 * device with "Show every source" (`KEYS.aiAlsoOpen`), and comes back from Settings, Reading.
 * Used by: components/entries/EntryList, EntryCard (EntryMeta).
 */
import type { Entry, EntryAlso } from '@/types/api';
import { KEYS } from './storage-keys';

/** The list with every story told by an earlier row left out. Order is kept. */
export function foldAlso(entries: Entry[]): Entry[] {
  const folded = new Set<string>();
  const out: Entry[] = [];
  for (const e of entries) {
    if (folded.has(e.id)) continue;
    out.push(e);
    for (const a of e.also ?? []) folded.add(a.id);
  }
  return out.length === entries.length ? entries : out;
}

/** The other sources of a story, one per feed, named for the row ("Also in NOS, BBC"). */
export function alsoSources(entry: Pick<Entry, 'feed_id' | 'also'>): EntryAlso[] {
  const seen = new Set<string>([entry.feed_id]);
  const out: EntryAlso[] = [];
  for (const a of entry.also ?? []) {
    if (seen.has(a.feed_id)) continue;
    seen.add(a.feed_id);
    out.push(a);
  }
  return out;
}

/** A feed's name, short enough for the row: "tagesschau.de - Die Nachrichten der ARD" is "tagesschau.de". */
export function shortSource(title: string): string {
  const cut = title.split(/\s+[-–—|:]\s+/)[0].trim();
  return cut.length > 0 ? cut : title;
}

/** Whether this device shows every source (the fold undone). */
export function everySourceShown(): boolean {
  try {
    return localStorage.getItem(KEYS.aiAlsoOpen) === '1';
  } catch {
    return false;
  }
}

/** Dispatched on `window` when the fold is switched on this device. */
export const ALSO_FOLD_CHANGED = 'lh:also-fold-changed';

export function showEverySource(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEYS.aiAlsoOpen, '1');
    else localStorage.removeItem(KEYS.aiAlsoOpen);
  } catch {
    // Private mode: the choice lasts for the page.
  }
  window.dispatchEvent(new Event(ALSO_FOLD_CHANGED));
}

/** Dispatched on `window` with a story id: the shell opens that story (a source in "Also in", a cited story). */
export const OPEN_STORY = 'lh:open-story';

export function openStory(id: string): void {
  window.dispatchEvent(new CustomEvent<string>(OPEN_STORY, { detail: id }));
}
