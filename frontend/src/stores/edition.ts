/**
 * @file edition.ts
 * @description Today's edition at run time. The server binds it (which stories, their sections and order, the seed, the lines); this store fetches it (`GET /v1/today`, re-checked with its ETag), keeps it on the device for offline, and lays the pages out for the stage: turns and jumps, opening a story (with the fallback chain), the tally at the end, and the reader's own fields (what was opened here, the Quote page, the place). Add them, a new edition now, lead, hold and fewer like this are the server's; their answer is laid out again here. A new edition that comes while Today is on screen is offered, not swapped in (`dueWhileShown`). Earlier issues are fetched by id (`openIssue`, `backToToday`): while one is shown, the binding in the store is that issue, nothing is saved, and the checks pause.
 * Not persisted by zustand: the edition lives on this device through lib/edition/persist. The pages are always re-flowed from the story order.
 * Used by: components/edition (EditionView and its parts), routes/_app, settings (Reading), the Today pane row (useEditionSummary).
 */
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { api, type TodayResult } from '@/api/client';
import { cardToEntry } from '@/lib/edition/card';
import { bindPages, cachePages, firstStoryOn, pageOfStory, quoteStoryOf, sectionSummaries, storyOrder } from '@/lib/edition/binder';
import { EDITION_CHANGED, fromServer, loadBinding, loadToday, saveToday } from '@/lib/edition/persist';
import { timeLabel } from '@/lib/edition/schedule';
import { pickHighlight, quoteBooks, ringFrom } from '@/lib/edition/shelf';
import type { EditionBinding, EditionPage, Grid, SectionSummary, ShelfQuote, TodayMeta } from '@/lib/edition/types';
import { loadCopy } from '@/lib/offline/read-later-copies';
import { getEffectiveOfflineStateSnapshot } from '@/hooks/useEffectiveOfflineState';
import type { Entry } from '@/types/api';
import { useBooksStore } from './books';
import { useEntriesStore } from './entries';
import { useAiStore } from './ai';
import { toastUndo, useToastsStore } from './toasts';

export type EditionStatus = 'idle' | 'binding' | 'ready' | 'offline-empty';

interface EditionState {
  binding: EditionBinding | null;
  /** What the server said beside the edition: the next bind time, the optional editions, finished feeds, holds. */
  meta: TodayMeta | null;
  status: EditionStatus;
  grid: Grid | null;
  pages: EditionPage[];
  /** Index of the current page. */
  page: number;
  /** The direction of the last turn, for the slide (cleared by the view). */
  turn: -1 | 0 | 1;
  /** Stories read so far: the server's word at the last status refresh, plus what was opened or marked here. */
  readIds: ReadonlySet<string>;
  sections: SectionSummary[];
  /** New unread stories published since the bind (or the last Add them). */
  newCount: number;
  /** A new edition came while Today is on screen: the bar offers it instead of swapping it in. */
  dueWhileShown: boolean;
  /** The stories of the edition as the server has them, for opening without another request. */
  entries: Map<string, Entry>;
  /** Statuses should be asked of the server at the next layout (mount, a new edition, Add them, focus). */
  staleStatus: boolean;
  /** The id (its bind time) of the past issue on show; null is the current edition. */
  issue: string | null;

  /** Shows the edition kept on this device at once, then asks the server for the current one (it binds one first when due). `underReader`: a new edition is offered, not swapped in. */
  ensureBound: (opts?: { underReader?: boolean }) => Promise<void>;
  /** Takes the new edition the bar offers (or asks for the current one). */
  bindNow: () => Promise<void>;
  /** A fresh edition of the unread stories now, on top of the day's. Does nothing offline or on a past issue; with nothing unread it keeps the current edition and says so. */
  bindManual: () => Promise<void>;
  layout: (grid: Grid, anchor?: string | null) => Promise<void>;
  goTo: (index: number) => void;
  turnBy: (delta: -1 | 1) => void;
  jumpSection: (id: string) => void;
  home: () => void;
  end: () => void;
  open: (id: string) => Promise<Entry>;
  /** Stories shown as read between reflows (statuses seen elsewhere). */
  noteRead: (ids: Iterable<string>) => void;
  order: () => string[];
  /** Re-checks Today (an unchanged edition is a 304): the count of new stories, the lines, an edition bound meanwhile. */
  refreshNew: () => Promise<void>;
  addNew: () => Promise<void>;
  markRest: () => Promise<string[]>;
  /** Shows an earlier issue by its id. */
  openIssue: (id: string) => Promise<void>;
  /** Back from a past issue to the current edition, where the reader was. */
  backToToday: () => Promise<void>;
  /** "Lead with this": the story goes first in Top stories and the reader lands on the cover. */
  leadWith: (id: string) => Promise<void>;
  /** "Hold for tomorrow": the story leaves this edition and leads Top stories in the next. */
  holdForTomorrow: (id: string) => Promise<void>;
  /** "Fewer like this": one more step of weight on the story's feed, from the next edition. */
  fewerLikeThis: (id: string) => Promise<void>;
  /** The evening and weekend editions on or off (Settings, Reading). */
  setOptions: (options: { evening: boolean; weekend: boolean }) => Promise<void>;
  /** Forgets every feed's weight (Settings, Reading). */
  resetWeights: () => Promise<void>;
  /** The page of a story in the current layout, or -1. The page on show wins: the phone's front page repeats stories of the first section. */
  pageOf: (id: string) => number;
  reset: () => void;
}

/** "17:00": the next time an edition is bound, as the server said. */
export function nextBindTime(): string {
  const at = useEditionStore.getState().meta?.nextBindAt ?? loadToday()?.meta?.nextBindAt;
  return at ? timeLabel(at) : '06:00';
}

/** This device's time zone, where editions bind at 06:00. */
const zone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
};

const isOffline = () => getEffectiveOfflineStateSnapshot().effectiveOffline;

/** How long a bind waits for the books before it goes without a shelf quote. */
const SHELF_WAIT_MS = 4000;
/** Books tried (in the seed's order) before giving up on a shelf quote. */
const SHELF_BOOKS_TRIED = 3;

const within = <T,>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('slow')), ms))]);

let booksWarm: Promise<unknown> | null = null;
/** Starts asking for the books early (the shelf quote needs them), beside the stories; chooseShelfQuote joins the same request. */
function warmBooks(): void {
  if (booksWarm || isOffline() || useBooksStore.getState().books.length > 0) return;
  booksWarm = within(useBooksStore.getState().fetchBooks(), SHELF_WAIT_MS)
    .catch(() => undefined)
    .finally(() => {
      booksWarm = null;
    });
}

/** A highlight from a book the reader is in, for the edition's Quote page; null when there is none or the books cannot be reached. Never throws. */
export async function chooseShelfQuote(seed: number, now: number): Promise<ShelfQuote | null> {
  try {
    const books = useBooksStore.getState();
    if (books.books.length === 0 && !isOffline()) await (booksWarm ?? within(books.fetchBooks(), SHELF_WAIT_MS));
    const { books: list, progressCache, recentBookActivity, highlightsByBook } = useBooksStore.getState();
    const pool = ringFrom(quoteBooks(list, progressCache, recentBookActivity, now), seed).slice(0, SHELF_BOOKS_TRIED);
    for (const book of pool) {
      let highlights = highlightsByBook[book.id];
      if (!highlights) {
        if (isOffline()) continue;
        highlights = await within(api.getBookHighlights(book.id), SHELF_WAIT_MS).catch(() => []);
      }
      const found = pickHighlight(book, highlights, progressCache[book.id]?.percentage ?? 0, seed);
      if (found) return found;
    }
  } catch {
    /* no shelf quote today */
  }
  return null;
}


/**
 * What a reflow keeps: the page's first story; on an Opener, which has no story of its own, a negative number that names the section (`-(1 + its index)`); none on the cover or the end.
 */
/** An anchor on a section's Opener page is `opener:<section index>`: an Opener has no story id of its own, and the prefix can never be a record id. */
const OPENER_ANCHOR = 'opener:';

export function anchorOf(binding: EditionBinding, page: EditionPage | undefined): string | null {
  if (!page || page.kind !== 'page') return null;
  if (page.template === 'opener') {
    const at = binding.sections.findIndex((s) => s.id === page.sectionId);
    return at < 0 ? null : `${OPENER_ANCHOR}${at}`;
  }
  return firstStoryOn(page) ?? firstOf(binding, page.sectionId);
}

function firstOf(binding: EditionBinding, sectionId: string | null): string | null {
  const s = binding.sections.find((x) => x.id === sectionId);
  return s?.storyIds.find((id) => binding.cards[id]) ?? null;
}

/** Where an anchor lands in new pages: the page it starts (an Opener has no story of its own, so a reflow from an Opener lands on the page after it). */
function pageForAnchor(pages: readonly EditionPage[], anchor: string | null, binding?: EditionBinding): number {
  if (anchor == null) return 0;
  if (anchor.startsWith(OPENER_ANCHOR)) {
    const sectionId = binding?.sections[Number(anchor.slice(OPENER_ANCHOR.length))]?.id;
    const at = pages.findIndex((p) => p.template === 'opener' && p.sectionId === sectionId);
    return at < 0 ? 0 : at;
  }
  // An Opener teases the stories that follow it, and the phone's front page shows stories that are also in their section's list: neither counts as the page an anchor starts.
  let i = pages.findIndex((p) => p.kind === 'page' && p.template !== 'opener' && firstStoryOn(p) === anchor);
  if (i < 0) i = pageOfStory(pages, anchor);
  return i < 0 ? 0 : i;
}

const initial = {
  binding: null as EditionBinding | null,
  meta: null as TodayMeta | null,
  status: 'idle' as EditionStatus,
  grid: null as Grid | null,
  pages: [] as EditionPage[],
  page: 0,
  turn: 0 as -1 | 0 | 1,
  readIds: new Set<string>() as ReadonlySet<string>,
  sections: [] as SectionSummary[],
  newCount: 0,
  dueWhileShown: false,
  entries: new Map<string, Entry>(),
  staleStatus: true,
  issue: null as string | null,
};

/** What Today keeps while a past issue is shown. */
interface TodayStash {
  binding: EditionBinding | null;
  pages: EditionPage[];
  page: number;
  readIds: ReadonlySet<string>;
  sections: SectionSummary[];
  newCount: number;
  dueWhileShown: boolean;
  staleStatus: boolean;
}
let stash: TodayStash | null = null;

let layoutToken = 0;
/** The ETag of the answer the binding came from. */
let etag: string | null = null;
/** A new edition that came while Today was on screen, until the reader takes it. */
let pending: TodayResult | null = null;
/** The check under way, so two callers share one request. */
let syncing: Promise<void> | null = null;
/** Today's lines while the server writes them: the edition they are for, how many checks, and the next one. */
let linesFor = 0;
let linesTries = 0;
let linesTimer: ReturnType<typeof setTimeout> | null = null;
/** The server writes the lines right after binding, one piece at a time on a slow box: check again after this long, at most this many times. */
const LINES_AGAIN_MS = 45_000;
const LINES_MAX_TRIES = 40;

/** A section Add them asked to land on: whichever layout finishes last (a mount or resize reflow can supersede the one Add them started) puts the reader there. */
let pendingJump: string | null = null;

const sameOrder = (a: EditionBinding, b: EditionBinding) =>
  a.sections.length === b.sections.length && a.sections.every((s, i) => s.id === b.sections[i].id && s.storyIds.join() === b.sections[i].storyIds.join());

export const useEditionStore = create<EditionState>()((set, get) => {
  /** Saves Today on this device; a past issue is not kept. */
  const save = (binding: EditionBinding) => {
    if (!get().issue) saveToday({ binding, etag, meta: get().meta });
  };
  const persist = (binding: EditionBinding) => {
    save(binding);
    set({ binding });
  };

  const derive = (binding: EditionBinding, pages: EditionPage[], read: ReadonlySet<string>) => sectionSummaries(binding, pages, read);

  /** While the lines are being written, Today is checked again now and then (a 304 when nothing changed). */
  const watchLines = (binding: EditionBinding) => {
    if (linesTimer) clearTimeout(linesTimer);
    linesTimer = null;
    const ai = useAiStore.getState().status;
    if (binding.ai?.done || ai?.show.today !== true || ai?.can.today !== true) return;
    if (linesFor !== binding.boundAt) {
      linesFor = binding.boundAt;
      linesTries = 0;
    }
    if (++linesTries > LINES_MAX_TRIES) return;
    linesTimer = setTimeout(() => void get().refreshNew(), LINES_AGAIN_MS);
  };

  /**
   * Takes a Today answer. The same edition keeps this device's fields (and is laid out again when its stories changed, unless the caller does it); a new one starts fresh, with a shelf quote from the reader's books. With `underReader`, a new edition is offered instead while pages are on screen.
   */
  const take = async (res: TodayResult, opts: { underReader?: boolean; relayout?: boolean } = {}) => {
    const { edition, ...meta } = res.answer;
    const prev = get().binding;
    const fresh = !prev || prev.boundAt !== edition.boundAt;
    if (fresh && prev && opts.underReader && get().pages.length > 0) {
      pending = res;
      set({ dueWhileShown: true, meta, newCount: meta.newCount });
      return;
    }
    pending = null;
    let binding = fromServer(edition, prev);
    if (fresh) {
      const quote = await chooseShelfQuote(binding.seed, Date.now());
      if (quote) binding = { ...binding, shelfQuote: quote };
    }
    if (get().issue) return;
    etag = res.etag;
    set({ meta });
    persist(binding);
    if (fresh) {
      set({ status: 'ready', pages: [], page: 0, turn: 0, readIds: new Set(binding.opened), sections: [], newCount: meta.newCount, dueWhileShown: false, entries: new Map(), staleStatus: true, grid: null });
    } else {
      set({ status: 'ready', newCount: meta.newCount, dueWhileShown: false });
      const grid = get().grid;
      if (opts.relayout !== false && grid && prev && !sameOrder(prev, binding)) await get().layout(grid);
    }
    watchLines(binding);
  };

  /** Asks the server for Today, sending the ETag: an unchanged edition is a 304. */
  const sync = (opts: { underReader?: boolean } = {}): Promise<void> => {
    if (get().issue || isOffline()) return Promise.resolve();
    syncing ??= (async () => {
      const had = get().binding;
      if (!had) {
        set({ status: 'binding' });
        warmBooks();
      }
      try {
        const res = await api.getToday(zone(), had ? etag : null);
        if (res) await take(res, opts);
        else if (had) watchLines(had);
      } catch {
        // The network failed under us: keep what there is.
      }
      if (get().status === 'binding') set({ status: get().binding ? 'ready' : 'offline-empty' });
    })().finally(() => {
      syncing = null;
    });
    return syncing;
  };

  /** Runs one of the server's edits of the edition; a failure says so and changes nothing. */
  const edit = async (call: () => Promise<TodayResult | null>, failed: string): Promise<boolean> => {
    if (isOffline()) {
      useToastsStore.getState().push({ message: `${failed}: you are offline` });
      return false;
    }
    try {
      const res = await call();
      if (res && !get().issue) await take(res, { relayout: false });
      return true;
    } catch {
      useToastsStore.getState().push({ message: failed });
      return false;
    }
  };

  return {
    ...initial,

    ensureBound: async (opts = {}) => {
      const s = get();
      if (s.status === 'binding' || s.issue) return;
      if (!s.binding) {
        const stored = loadToday();
        if (stored) {
          etag = stored.etag;
          set({ binding: stored.binding, meta: stored.meta, newCount: stored.meta?.newCount ?? 0, status: 'ready', readIds: new Set(stored.binding.opened), staleStatus: true });
        }
      }
      if (isOffline()) {
        set({ status: get().binding ? 'ready' : 'offline-empty' });
        return;
      }
      await sync(opts);
    },

    bindNow: async () => {
      if (isOffline() || get().issue) return;
      const offered = pending;
      if (offered) await take(offered);
      else await sync();
    },

    bindManual: async () => {
      const s = get();
      if (isOffline() || s.issue || s.status === 'binding') return;
      const grid = s.grid;
      try {
        const res = await api.bindTodayNow();
        if (res) await take(res);
      } catch (err) {
        useToastsStore.getState().push({ message: (err as { status?: number }).status === 409 ? 'Nothing new to bind' : 'Could not bind a new edition' });
        return;
      }
      // Lay the new edition out at once, so the stage shows its cover whatever the clock says.
      const after = get();
      if (grid && after.binding && after.binding !== s.binding && after.pages.length === 0) await after.layout(grid);
    },

    layout: async (grid, anchor) => {
      const token = ++layoutToken;
      if (!get().binding) return;

      // The statuses are asked first; everything after this is read from the store as it is by then, so a page turned while the request ran is not undone.
      if (get().staleStatus && !isOffline()) {
        const ids = Object.keys(get().binding?.cards ?? {});
        const seen: string[] = [];
        try {
          const res = await api.getEntries({ entry_ids: ids, limit: 500 });
          for (const e of res.entries) {
            if (e.status === 'read') seen.push(e.id);
            if (!get().entries.has(e.id)) get().entries.set(e.id, e);
          }
        } catch {
          /* statuses stay as they were */
        }
        if (token !== layoutToken) return;
        set((s) => ({ staleStatus: false, readIds: new Set([...s.readIds, ...seen]) }));
      }
      const before = get();
      const binding = before.binding;
      if (!binding) return;
      // A resize keeps the first story of the current page at the start of a page.
      const keep = anchor !== undefined ? anchor : before.pages.length > 0 ? anchorOf(binding, before.pages[before.page]) : binding.anchor;
      const wasEnd = before.pages.length > 0 && before.pages[before.page]?.kind === 'end';
      const read = new Set(before.readIds);
      for (const id of binding.opened) read.add(id);

      // The first layout of a visit (a reload) starts from the plan this device already made: the same pages, so the reader lands on the same page number. A resize needs the anchor, which re-plans around it.
      const live = keep;
      const storyAnchor = live != null && !live.startsWith(OPENER_ANCHOR) ? live : null;
      let pages = bindPages(binding, grid, { read });
      let anchored = false;
      if (storyAnchor != null && (before.pages.length > 0 || anchor !== undefined || !pages.some((p) => p.kind === 'page' && p.template !== 'opener' && firstStoryOn(p) === storyAnchor))) {
        pages = bindPages(binding, grid, { read, anchor: storyAnchor });
        anchored = true;
      }
      let next: EditionBinding = anchored ? binding : cachePages(binding, grid, pages);
      next = { ...next, quoteStoryId: quoteStoryOf(pages) ?? next.quoteStoryId };
      let page = wasEnd && keep == null ? pages.length - 1 : pageForAnchor(pages, live, binding);
      const sections = derive(next, pages, read);
      const jump = pendingJump ? sections.find((x) => x.id === pendingJump && x.pages > 0) : undefined;
      if (jump) page = jump.firstPage;
      pendingJump = null;
      next = { ...next, anchor: anchorOf(next, pages[page]) };
      save(next);
      set({ binding: next, grid, pages, page, readIds: read, sections, status: 'ready', turn: 0 });
    },

    goTo: (index) => {
      const { pages, page, binding } = get();
      if (pages.length === 0) return;
      const i = Math.min(pages.length - 1, Math.max(0, index));
      if (i === page) return;
      set({ page: i, turn: i > page ? 1 : -1 });
      if (binding) {
        const anchor = anchorOf(binding, pages[i]);
        if (anchor !== binding.anchor) persist({ ...binding, anchor });
      }
    },
    turnBy: (delta) => get().goTo(get().page + delta),
    jumpSection: (id) => {
      const target = get().sections.find((s) => s.id === id);
      if (target && target.pages > 0) get().goTo(target.firstPage);
    },
    home: () => get().goTo(0),
    end: () => get().goTo(get().pages.length - 1),

    open: async (id) => {
      const { binding, entries, readIds } = get();
      const card = binding?.cards[id];
      let entry: Entry | undefined = entries.get(id) ?? useEntriesStore.getState().entries.find((e) => e.id === id);
      if (!entry) {
        try {
          entry = await api.getEntry(id);
        } catch {
          entry = (await loadCopy(id).catch(() => null)) ?? undefined;
        }
      }
      if (!entry && card) entry = cardToEntry(card);
      if (!entry) throw new Error(`Story ${id} is not in today's edition`);
      const alreadyRead = readIds.has(id);
      const current = get().binding;
      const read = new Set(get().readIds).add(id);
      if (current) {
        const opened = current.opened.includes(id) ? current.opened : [...current.opened, id];
        persist({ ...current, opened });
      }
      const latest = get().binding;
      set({ readIds: read, sections: latest ? derive(latest, get().pages, read) : get().sections });
      return alreadyRead && entry.status === 'unread' ? { ...entry, status: 'read' } : entry;
    },

    noteRead: (ids) => {
      const { readIds, binding, pages } = get();
      if (!binding) return;
      const next = new Set(readIds);
      let changed = false;
      for (const id of ids) {
        if (binding.cards[id] && !next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      if (changed) set({ readIds: next, sections: derive(binding, pages, next) });
    },

    order: () => storyOrder(get().pages),
    pageOf: (id) => {
      const { pages, page } = get();
      return pages[page]?.slots.some((s) => s.storyId === id) ? page : pageOfStory(pages, id);
    },

    refreshNew: () => sync({ underReader: true }),

    addNew: async () => {
      const { binding, issue } = get();
      if (!binding || issue) return;
      const ok = await edit(() => api.addToToday(), 'Could not add the new stories');
      const next = get().binding;
      if (!ok || !next) return;
      set({ newCount: 0, staleStatus: true });
      const grid = get().grid;
      if (grid && next.sections.some((s) => s.id === 'new')) {
        pendingJump = 'new';
        await get().layout(grid, firstOf(next, 'new'));
      }
    },

    leadWith: async (id) => {
      const { binding, issue } = get();
      if (!binding || issue || !binding.cards[id]) return;
      if (!(await edit(() => api.editToday('lead', id), 'Could not lead with this story'))) return;
      const grid = get().grid;
      if (grid) {
        await get().layout(grid, null);
        get().goTo(0);
      }
      useToastsStore.getState().push({ message: `Leading with “${binding.cards[id]?.title ?? ''}”` });
    },

    holdForTomorrow: async (id) => {
      const { binding, issue, pages, page } = get();
      if (!binding || issue || !binding.cards[id]) return;
      // The page keeps its place where it can: the anchor moves on when the held story was it.
      const here = anchorOf(binding, pages[page]);
      const order = get().order();
      const at = order.indexOf(id);
      const keep = here === id ? (order[at + 1] ?? order[at - 1]) : undefined;
      if (!(await edit(() => api.editToday('hold', id), 'Could not hold the story'))) return;
      const grid = get().grid;
      if (grid) await get().layout(grid, keep);
      toastUndo('Held for tomorrow', () => {
        void (async () => {
          if (get().issue || !(await edit(() => api.editToday('unhold', id), 'Could not put the story back'))) return;
          const g = get().grid;
          if (g) await get().layout(g);
        })();
      });
    },

    fewerLikeThis: async (id) => {
      const card = get().binding?.cards[id];
      if (!card) return;
      try {
        const { before } = await api.setFeedWeight({ feed_id: card.feedId, bump: true });
        toastUndo(`Fewer from ${card.feedTitle} from the next edition`, () => void api.setFeedWeight({ feed_id: card.feedId, weight: before }).catch(() => undefined));
      } catch {
        useToastsStore.getState().push({ message: 'Could not change the feed’s weight' });
      }
    },

    setOptions: async (options) => {
      const before = get().meta;
      if (before) set({ meta: { ...before, ...options } });
      const ok = await edit(() => api.setTodayOptions(options), 'Could not change the editions');
      if (!ok && before) set({ meta: before });
    },

    resetWeights: async () => {
      try {
        await api.resetFeedWeights();
        const meta = get().meta;
        if (meta) set({ meta: { ...meta, weightedFeeds: 0 } });
      } catch {
        useToastsStore.getState().push({ message: 'Could not reset the feed preferences' });
      }
    },

    markRest: async () => {
      const { binding, readIds, entries } = get();
      if (!binding) return [];
      const opened = new Set(binding.opened);
      const ids = Object.keys(binding.cards).map((s) => s).filter((id) => !opened.has(id) && !readIds.has(id));
      if (ids.length === 0) return [];
      const extra = ids.map((id) => entries.get(id) ?? cardToEntry(binding.cards[id]));
      const marked = await useEntriesStore.getState().markAllAsRead(ids, `Marked ${ids.length} ${ids.length === 1 ? 'story' : 'stories'} read`, extra);
      const read = new Set(get().readIds);
      for (const id of marked) read.add(id);
      set({ readIds: read, sections: derive(binding, get().pages, read) });
      return marked;
    },

    openIssue: async (id) => {
      const s = get();
      if (s.issue === id) return;
      let edition;
      try {
        edition = await api.getTodayIssue(id);
      } catch {
        useToastsStore.getState().push({ message: isOffline() ? 'Earlier issues need a connection' : 'Could not open that issue' });
        return;
      }
      const past = fromServer(edition, null);
      const now = get();
      // Today's state waits where it is; moving from one past issue to another keeps the first stash.
      if (!now.issue) stash = { binding: now.binding, pages: now.pages, page: now.page, readIds: now.readIds, sections: now.sections, newCount: now.newCount, dueWhileShown: now.dueWhileShown, staleStatus: now.staleStatus };
      layoutToken++;
      pendingJump = null;
      set({ issue: id, binding: past, pages: [], page: 0, turn: 0, readIds: new Set(), sections: [], newCount: 0, dueWhileShown: false, staleStatus: true });
      const grid = get().grid;
      if (grid) await get().layout(grid, null);
    },

    backToToday: async () => {
      const s = get();
      if (!s.issue) return;
      const kept = stash;
      stash = null;
      layoutToken++;
      pendingJump = null;
      set({ issue: null, ...(kept ?? { binding: loadBinding(), pages: [], page: 0, readIds: new Set<string>(), sections: [], newCount: 0, dueWhileShown: false, staleStatus: true }), turn: 0 });
      const { grid, binding } = get();
      if (binding && !kept) set({ readIds: new Set(binding.opened) });
      // The pages are Today's own again; a layout keeps the reader's page and refreshes the statuses.
      if (grid) await get().layout(grid);
      // The checks were paused: catch up with a new edition and with new stories.
      await sync({ underReader: true });
    },

    reset: () => {
      layoutToken++;
      pendingJump = null;
      stash = null;
      pending = null;
      etag = null;
      if (linesTimer) clearTimeout(linesTimer);
      linesTimer = null;
      set({ ...initial, entries: new Map(), readIds: new Set() });
    },
  };
});

/** What the pane's Today row says: when it was bound and how many pages this device laid out. */
export function summaryText(binding: EditionBinding | null, pageCount: number, bindTime = '06:00'): string {
  if (!binding) return `Binds at ${bindTime}`;
  const bound = `Bound at ${timeLabel(binding.boundAt)}`;
  return pageCount > 0 ? `${bound} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}` : bound;
}

/** The page count of the last layout this device kept (cover and end page included), from the live pages or the stored plan. */
export function pageCountOf(binding: EditionBinding | null, live: number): number {
  if (live > 0) return live;
  const caches = Object.values(binding?.pageCache ?? {});
  const last = caches[caches.length - 1];
  return last ? last.pages.length + 2 : 0;
}

export function useEditionSummary(): { bound: boolean; detail: string } {
  const live = useEditionStore((s) => s.binding);
  const pages = useEditionStore((s) => s.pages.length);
  // Re-read when the optional editions change: the next bind time depends on them.
  const evening = useEditionStore((s) => s.meta?.evening);
  const [stored, setStored] = useState(() => loadToday());
  useEffect(() => {
    const sync = () => setStored(loadToday());
    window.addEventListener(EDITION_CHANGED, sync);
    return () => window.removeEventListener(EDITION_CHANGED, sync);
  }, []);
  const binding = live ?? stored?.binding ?? null;
  return { bound: !!binding, detail: summaryText(binding, pageCountOf(binding, pages), evening ?? stored?.meta?.evening ? nextBindTime() : undefined) };
}
