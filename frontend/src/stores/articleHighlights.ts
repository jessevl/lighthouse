/**
 * @file articleHighlights.ts
 * @description The highlights a reader made in stories. `byEntry` holds the ones of stories that were opened (the reader draws them), `all` holds every one with its story (the Commonplace). Changes are drawn at once and sent after: a request that cannot reach the server goes into the offline queue (lib/offline/keep-queue) and the highlight stays, marked "Waiting to sync"; a request the server refuses is taken back. Ids are chosen on the device, so a highlight has one id before and after it is sent.
 * Used by: components/entries/useArticleHighlights, the Commonplace, the story's highlight menu.
 */
import { create } from 'zustand';
import { api } from '@/api/client';
import type { Anchor } from '@/lib/article-anchor';
import { isOfflineFailure, mergeWaiting, newKeepId, queuedKeepAdds, queueKeepAdd, queueKeepEdit, queueKeepRemove } from '@/lib/offline/keep-queue';
import type { Entry, EntryHighlight, StoryHighlight } from '@/types/api';

interface ArticleHighlightsState {
  byEntry: Record<string, EntryHighlight[]>;
  all: StoryHighlight[];
  allLoaded: boolean;
  /** A highlight to scroll to when its story opens (set by the Commonplace's Open). */
  focus: { entryId: string; id: string } | null;
  setFocus: (focus: { entryId: string; id: string } | null) => void;
  fetchForEntry: (entryId: string) => Promise<void>;
  fetchAll: () => Promise<void>;
  add: (entry: Entry, anchor: Anchor, color: string, note?: string) => EntryHighlight;
  update: (entryId: string, id: string, patch: { note?: string; color?: string }) => void;
  /** The highlight moved because the story's text changed: remember where it is now (and tell the server). */
  move: (entryId: string, id: string, at: { paragraph: number; start: number; end: number }) => void;
  remove: (entryId: string, id: string) => void;
}

/** Sends one change; offline it waits in the queue, and when the server refuses it `undo` takes the change back. */
function send(run: () => Promise<unknown>, queue: () => void, undo: () => void): void {
  void run().catch((error: unknown) => {
    if (isOfflineFailure(error)) queue();
    else undo();
  });
}

type Setter = (fn: (s: ArticleHighlightsState) => Partial<ArticleHighlightsState>) => void;

function dropLocal(set: Setter, entryId: string, id: string) {
  set((s) => ({ byEntry: { ...s.byEntry, [entryId]: (s.byEntry[entryId] ?? []).filter((h) => h.id !== id) }, all: s.all.filter((h) => h.id !== id) }));
}

/** What is drawn for a story plus the highlights waiting in the offline queue that the store does not hold (it is empty after a reload). */
function withQueued(entryId: string, drawn: EntryHighlight[]): EntryHighlight[] {
  const have = new Set(drawn.map((h) => h.id));
  const waiting = queuedKeepAdds('entry', entryId)
    .filter((q) => !have.has(q.id))
    .map(({ id, data }): EntryHighlight => ({
      id,
      entry_id: entryId,
      paragraph: Number(data.paragraph) || 0,
      start: Number(data.start) || 0,
      end: Number(data.end) || 0,
      text: String(data.text ?? ''),
      note: String(data.note ?? ''),
      color: String(data.color ?? ''),
      created_at: String(data.created_at ?? new Date().toISOString()),
    }));
  return waiting.length ? [...drawn, ...waiting] : drawn;
}

export const useArticleHighlightsStore = create<ArticleHighlightsState>()((set, get) => ({
  byEntry: {},
  all: [],
  allLoaded: false,
  focus: null,
  setFocus: (focus) => set({ focus }),

  fetchForEntry: async (entryId) => {
    try {
      const list = await api.getEntryHighlights(entryId);
      set((s) => ({ byEntry: { ...s.byEntry, [entryId]: mergeWaiting(list, withQueued(entryId, s.byEntry[entryId] ?? [])).reverse() } }));
    } catch {
      // Offline: what is drawn stays, and after a reload the queue redraws what was made offline.
      set((s) => ({ byEntry: { ...s.byEntry, [entryId]: withQueued(entryId, s.byEntry[entryId] ?? []) } }));
    }
  },

  fetchAll: async () => {
    try {
      const all = await api.getAllEntryHighlights();
      set((s) => ({ all: mergeWaiting(all, s.all), allLoaded: true }));
    } catch {
      set({ allLoaded: true });
    }
  },

  add: (entry, anchor, color, note = '') => {
    const highlight: EntryHighlight = {
      id: newKeepId(),
      entry_id: entry.id,
      paragraph: anchor.paragraph,
      start: anchor.start,
      end: anchor.end,
      text: anchor.text,
      note,
      color,
      created_at: new Date().toISOString(),
    };
    const story: StoryHighlight = {
      ...highlight,
      entry_title: entry.title ?? '',
      entry_url: entry.url ?? '',
      entry_author: entry.author ?? '',
      feed_id: entry.feed?.id ?? '',
      feed_title: entry.feed?.title ?? '',
    };
    set((s) => ({ byEntry: { ...s.byEntry, [entry.id]: [...(s.byEntry[entry.id] ?? []), highlight] }, all: [story, ...s.all] }));
    const data = { text: anchor.text, start: anchor.start, end: anchor.end, paragraph: anchor.paragraph, color, note, id: highlight.id, created_at: highlight.created_at };
    send(
      () => api.createEntryHighlight(entry.id, data),
      () => queueKeepAdd('entry', entry.id, highlight.id, data),
      () => dropLocal(set, entry.id, highlight.id),
    );
    return highlight;
  },

  update: (entryId, id, patch) => {
    const apply = <T extends { id: string }>(h: T): T => (h.id === id ? { ...h, ...patch } : h);
    set((s) => ({ byEntry: { ...s.byEntry, [entryId]: (s.byEntry[entryId] ?? []).map(apply) }, all: s.all.map(apply) }));
    send(
      () => api.updateEntryHighlight(entryId, id, patch),
      () => queueKeepEdit('entry', entryId, id, patch),
      () => void get().fetchForEntry(entryId),
    );
  },

  move: (entryId, id, at) => {
    const apply = <T extends { id: string }>(h: T): T => (h.id === id ? { ...h, ...at } : h);
    set((s) => ({ byEntry: { ...s.byEntry, [entryId]: (s.byEntry[entryId] ?? []).map(apply) }, all: s.all.map(apply) }));
    send(
      () => api.updateEntryHighlight(entryId, id, at),
      () => queueKeepEdit('entry', entryId, id, at),
      () => {},
    );
  },

  remove: (entryId, id) => {
    const before = get();
    dropLocal(set, entryId, id);
    send(
      () => api.deleteEntryHighlight(entryId, id),
      () => queueKeepRemove('entry', entryId, id),
      () => set(() => ({ byEntry: before.byEntry, all: before.all })),
    );
  },
}));
