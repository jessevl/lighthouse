/**
 * @file frontLead.ts
 * @description The lead the Feeds list shows on top of a front page (lib/arrange), so J and K walk it first. Only the list knows whether there is room for a lead (the stage, the phone), so it publishes the ids while nothing is open and leaves them alone while a story is open: the order the reader walks does not change under it when the list narrows beside the story.
 * Used by: EntryList (publishes), routes/_app (J and K, Previous and Next).
 */
import { create } from 'zustand';

interface FrontLeadState {
  /** The view the lead belongs to (lib/view-scope key); null before any list published. */
  scope: string | null;
  ids: string[];
  publish: (scope: string, ids: string[]) => void;
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

export const useFrontLeadStore = create<FrontLeadState>((set) => ({
  scope: null,
  ids: [],
  publish: (scope, ids) => set((s) => (s.scope === scope && same(s.ids, ids) ? s : { scope, ids })),
}));

const NONE: string[] = [];

/** The published lead of `scope`, or none when another view published it. */
export function useFrontLead(scope: string): string[] {
  return useFrontLeadStore((s) => (s.scope === scope ? s.ids : NONE));
}
