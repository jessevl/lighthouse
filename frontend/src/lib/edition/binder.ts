/**
 * @file binder.ts
 * @description Turns a binding into pages for a grid. Greedy: for each section, the next page is the best-scoring template that fits (never the one before it, never two picture-heavy pages in a row), preferring the section's rhythm (opening, lead, something to sit with, a close). When nothing fits it relaxes the picture-heavy rule, then the same-template rule, then falls back to a Briefing, so no story is ever left unplaced. Deterministic for a binding and a grid. Every story is laid out: read ones stay on their pages until the next bind (they only show the Read chip).
 * The phone has two kinds of page only, a front page and lists (lib/edition/phone), so none of the above chooses there; the front page's stories are also in their section's list. Pure.
 * Used by: stores/edition, components/edition.
 */
import { phoneCoverSlots, phoneListSlots, planPhoneSection } from './phone';
import { rng } from './seed';
import { wantsShelfQuote } from './shelf';
import { firstStoryOfSlots, openerTake, PAGE_TEMPLATES, RHYTHM_PHASE, shelfQuoteSlots, TEMPLATES, type PickCtx, type TileInfo } from './templates';
import type { CachedPage, EditionBinding, EditionPage, EditionSection, Grid, SectionSummary, ShelfQuote, StoryCard, TemplateId } from './types';

/** Bump when the binder's choices change; it drops every stored page plan. */
export const BINDER_VERSION = 5;
/** Stories a page is chosen from. */
export const WINDOW = 12;

export interface BindOptions {
  /** Stories read so far; they stay on their pages and only count in what is left. */
  read: ReadonlySet<string>;
  /** A story that must start a page (a resize keeps the reader where they were). Skips the page cache. */
  anchor?: string | null;
}

interface Live {
  section: EditionSection;
  ids: string[];
}

/** The sections that have stories, with every story (read or not) in reading order. */
function liveSections(binding: EditionBinding): Live[] {
  const out: Live[] = [];
  for (const section of binding.sections) {
    const ids = section.storyIds.filter((id) => binding.cards[id]);
    if (ids.length) out.push({ section, ids });
  }
  return out;
}

interface State {
  prev: TemplateId | null;
  quoteUsed: boolean;
  quoteStoryId: string | null;
  /** The reader's own highlight this edition's Quote page sets, until a page has taken it. */
  shelf: ShelfQuote | null;
  /** The shelf quote is still to come in a later section, so a story's quote waits. */
  holdStoryQuote: boolean;
  rand: () => number;
}

/** Plans one section's pages from its queue (the cover's lead already taken out). */
function planSection(binding: EditionBinding, grid: Grid, live: Live, queue: string[], total: number, anchor: string | null, state: State): CachedPage[] {
  const { section } = live;
  const cards = binding.cards;
  const plans: CachedPage[] = [];
  const briefingOnly = section.kind === 'briefing';
  let spotlightUsed = false;
  let lastPhase = -1;
  let q = queue.slice();

  const hasOpener = !briefingOnly && total >= 5 && q.length > 0;
  if (hasOpener) {
    // The Opener's tiles are the section's first stories, placed there and on no later page. A resize anchor inside them ends them early, so it starts the next page.
    const cap = openerTake(grid);
    const ai = anchor != null ? q.indexOf(anchor) : -1;
    const take = ai > 0 && ai < cap ? ai : cap;
    plans.push({ sectionId: section.id, template: 'opener', ids: q.slice(0, take), band: false });
    q = q.slice(take);
    state.prev = 'opener';
    lastPhase = 0;
  }

  while (q.length) {
    const band = !hasOpener && plans.length === 0 && grid.rows >= 4;
    const ai = anchor != null ? q.indexOf(anchor) : -1;
    const visible = ai > 0 ? q.slice(0, ai) : q;
    const start = ai === 0 ? anchor : null;
    const window: StoryCard[] = visible.slice(0, WINDOW).map((id) => cards[id]);
    const ctx: PickCtx = {
      grid,
      band,
      start,
      quoteStoryId: state.quoteStoryId,
      quoteUsed: state.quoteUsed || (state.holdStoryQuote && !!state.shelf),
      tail: window.length >= visible.length,
      pictures: window.filter((c) => c.picture).length,
    };
    // The reader's own highlight takes the edition's Quote page after the section's first lead page (never first, never in the last stories).
    if (state.shelf && !state.quoteUsed && start == null && plans.length > 0 && lastPhase >= 1 && lastPhase < 3 && visible.length > 2 && !briefingOnly && shelfQuoteSlots(grid, state.shelf.text, { band: false })) {
      plans.push({ sectionId: section.id, template: 'quote', ids: [], band: false, shelf: true });
      state.quoteUsed = true;
      state.shelf = null;
      state.prev = 'quote';
      lastPhase = 2;
      continue;
    }
    const prevHeavy = state.prev ? TEMPLATES[state.prev].pictureHeavy : false;
    const order: readonly TemplateId[] = briefingOnly ? ['briefing'] : PAGE_TEMPLATES;

    let best: { id: TemplateId; picks: StoryCard[]; score: number } | null = null;
    // 0: all rules. 1: picture-heavy rule dropped. 2: same-template rule dropped too.
    for (let relax = briefingOnly ? 2 : 0; relax <= 2 && !best; relax++) {
      for (const id of order) {
        const spec = TEMPLATES[id];
        if (id === 'spotlight' && spotlightUsed) continue;
        if (relax < 2 && id === state.prev) continue;
        if (relax < 1 && spec.pictureHeavy && prevHeavy) continue;
        if (spec.capacity(grid, band) === 0) continue;
        const picks = spec.pick(window, ctx);
        if (!picks || picks.length === 0) continue;
        const slots = spec.place(grid, picks, { band });
        if (!slots) continue;
        if (start != null && firstStoryOfSlots(slots) !== start) continue;
        const phase = RHYTHM_PHASE[id];
        let rhythm = phase === lastPhase + 1 ? 0.5 : phase > lastPhase ? 0.25 : 0;
        // A close belongs at the end of a section, not in the middle of it.
        if (phase === 3) rhythm = visible.length <= WINDOW ? rhythm : -0.2;
        // Look ahead at the section's end: a page that strands one or two stories leaves a near-empty last page, one that takes them all closes the section cleanly.
        const rest = ctx.tail ? visible.length - picks.length : Infinity;
        const ending = rest === 0 ? 0.15 : rest <= 2 ? -0.6 : 0;
        const score = spec.score(picks, ctx) + rhythm + ending + state.rand() * 0.01;
        if (!best || score > best.score) best = { id, picks, score };
      }
    }
    // A lone story left at the end of a section gets a page of its own (a Spotlight, long read or not), never a one-line list on an empty page.
    if (visible.length === 1 && (!best || best.picks.length === 1) && best?.id !== 'quote' && TEMPLATES.spotlight.capacity(grid, band) > 0) {
      const solo = [cards[visible[0]]];
      if (TEMPLATES.spotlight.place(grid, solo, { band })) best = { id: 'spotlight', picks: solo, score: 0 };
    }
    if (!best) {
      // Last resort: a Briefing of whatever fits (at least one story), even if a title has to run long.
      const picks = TEMPLATES.briefing.pick(window, { ...ctx, tail: true }) ?? [window[0]];
      best = { id: 'briefing', picks, score: 0 };
    }

    const picked = new Set(best.picks.map((c) => c.id));
    plans.push({ sectionId: section.id, template: best.id, ids: best.picks.map((c) => c.id), band });
    q = q.filter((id) => !picked.has(id));
    state.prev = best.id;
    if (best.id === 'quote') {
      state.quoteUsed = true;
      state.quoteStoryId = best.picks[0].id;
    }
    if (best.id === 'spotlight') spotlightUsed = true;
    const phase = RHYTHM_PHASE[best.id];
    lastPhase = phase === 3 ? 0 : phase;
  }
  return plans;
}

/** The page plan stored for `grid`, when it still describes exactly this edition. */
function fromCache(binding: EditionBinding, grid: Grid, live: Live[], leadId: string | null): CachedPage[] | null {
  const entry = binding.pageCache?.[grid.key];
  if (!entry || entry.v !== BINDER_VERSION) return null;
  const expected = new Set<string>(live.flatMap((l) => l.ids));
  if (leadId != null) expected.delete(leadId);
  const seen = new Set<string>();
  const order = live.map((l) => l.section.id);
  let at = 0;
  for (const p of entry.pages) {
    const idx = order.indexOf(p.sectionId, at);
    if (idx < 0) return null;
    at = idx;
    if (!TEMPLATES[p.template] || p.template === 'cover') return null;
    if (p.shelf && (p.template !== 'quote' || p.ids.length > 0 || !binding.shelfQuote)) return null;
    const section = live[idx];
    for (const id of p.ids) {
      if (!section.ids.includes(id)) return null;
      if (seen.has(id) || !expected.has(id)) return null;
      seen.add(id);
    }
  }
  if (seen.size !== expected.size) return null;
  // A section of 5 or more stories starts with its Opener, whose tiles are the section's first stories.
  for (let i = 0; i < live.length; i++) {
    const queue = i === 0 && leadId != null ? live[i].ids.slice(1) : live[i].ids;
    const first = entry.pages.find((p) => p.sectionId === live[i].section.id);
    if (!first) {
      if (queue.length) return null;
      continue;
    }
    const wantsOpener = live[i].section.kind !== 'briefing' && live[i].ids.length >= 5 && queue.length > 0;
    if (wantsOpener !== (first.template === 'opener')) return null;
    if (wantsOpener && first.ids.some((id, k) => id !== queue[k])) return null;
  }
  return entry.pages;
}

/** The ids of a section's first 3 stories in order, read ones included ("the paper keeps what you read"), never the cover's lead (the Cover shows 1 to 3 of them per row). */
function headlineIds(binding: EditionBinding, section: EditionSection, leadId: string | null): string[] {
  return section.storyIds.filter((i) => i !== leadId && binding.cards[i]).slice(0, 3);
}

/** The titles of a section's first stories in order, read ones included, up to 3, never the cover's lead. */
export function headlinesOf(binding: EditionBinding, section: EditionSection, leadId: string | null): string[] {
  return headlineIds(binding, section, leadId).map((i) => binding.cards[i].title);
}

/** The title of the first unread story of a section (else the first story), never the cover's lead: the Cover already shows that one. Empty when the lead is all the section has. */
function bestTitleOf(binding: EditionBinding, section: EditionSection, read: ReadonlySet<string>, leadId: string | null = null): string {
  const mine = section.storyIds.filter((i) => i !== leadId && binding.cards[i]);
  const id = mine.find((i) => !read.has(i)) ?? mine[0];
  return id != null ? binding.cards[id].title : '';
}

/**
 * The pages of an edition for a grid: the cover, each section's pages (an Opener, whose tiles are the section's first stories, when the section has 5 or more, otherwise a one-row band on its first page), and the end page. Read stories stay (the Read chip marks them).
 * With `anchor`, the anchor story starts a page. Without it, the stored `pageCache` for the grid is used when it is still consistent; not on the phone, whose pages follow the stage's exact height, which the cache does not know.
 * Store the result with `cachePages`.
 */
export function bindPages(binding: EditionBinding, grid: Grid, { read, anchor = null }: BindOptions): EditionPage[] {
  const live = liveSections(binding);
  const leadId = live[0]?.ids[0] ?? null;
  if (grid.phone) {
    // A section that is only the lead has no page of its own: the front page already shows all of it.
    const plans = live.filter((l) => l.ids.some((id) => id !== leadId)).flatMap((l) => planPhoneSection(grid, l.section, binding.cards, l.ids, anchor));
    return assemble(binding, grid, live, leadId, plans, read);
  }
  let plans = anchor == null ? fromCache(binding, grid, live, leadId) : null;
  if (!plans) {
    const hasStoryQuote = Object.values(binding.cards).some((c) => !!c.quote);
    const state: State = { prev: 'cover', quoteUsed: false, quoteStoryId: binding.quoteStoryId, shelf: wantsShelfQuote(binding.shelfQuote, hasStoryQuote, binding.seed) ? (binding.shelfQuote ?? null) : null, holdStoryQuote: false, rand: rng(binding.seed) };
    const built: CachedPage[] = [];
    plans = built;
    live.forEach((l, i) => {
      // A story's quote waits for the shelf quote, unless this is the last section (then the edition keeps one Quote page either way).
      state.holdStoryQuote = i < live.length - 1;
      const queue = i === 0 && leadId != null ? l.ids.slice(1) : l.ids;
      built.push(...planSection(binding, grid, l, queue, l.ids.length, anchor, state));
    });
  }
  return assemble(binding, grid, live, leadId, plans, read);
}

function assemble(binding: EditionBinding, grid: Grid, live: Live[], leadId: string | null, plans: CachedPage[], read: ReadonlySet<string>): EditionPage[] {
  const titleOf = new Map(live.map((l) => [l.section.id, l.section.title] as const));
  const tiles: TileInfo[] = live.map((l) => ({
    sectionId: l.section.id,
    title: l.section.title,
    bestTitle: bestTitleOf(binding, l.section, read, leadId),
    count: l.section.storyIds.length,
    left: l.ids.filter((id) => !read.has(id)).length,
  }));
  const pages: EditionPage[] = [];
  const coverSlots = grid.phone ? phoneCoverSlots(grid, live.flatMap((l) => l.ids.map((id) => binding.cards[id]))) : TEMPLATES.cover.place(grid, leadId != null ? [binding.cards[leadId]] : [], { band: false, tiles, force: true }) ?? [];
  pages.push({ index: 0, kind: 'cover', template: 'cover', sectionId: null, sectionPage: 0, sectionPages: 0, band: false, slots: coverSlots, next: null });

  const bySection = new Map<string, number>();
  for (const p of plans) bySection.set(p.sectionId, (bySection.get(p.sectionId) ?? 0) + 1);
  const counter = new Map<string, number>();
  const withPages = live.filter((l) => bySection.has(l.section.id));
  for (const p of plans) {
    const spec = TEMPLATES[p.template];
    const picks = p.ids.map((id) => binding.cards[id]);
    const slots = grid.phone ? phoneListSlots(grid, picks) : (p.shelf && binding.shelfQuote ? shelfQuoteSlots(grid, binding.shelfQuote.text, { band: p.band, force: true }) : spec.place(grid, picks, { band: p.band, sectionId: p.sectionId, sectionTitle: titleOf.get(p.sectionId), force: true })) ?? [];
    const n = (counter.get(p.sectionId) ?? 0) + 1;
    counter.set(p.sectionId, n);
    const total = bySection.get(p.sectionId) ?? 1;
    let next: EditionPage['next'] = null;
    if (n === total) {
      const at = withPages.findIndex((l) => l.section.id === p.sectionId);
      const following = withPages[at + 1];
      if (following) next = { sectionId: following.section.id, title: following.section.title, count: following.ids.length };
    }
    pages.push({ index: pages.length, kind: 'page', template: p.template, sectionId: p.sectionId, sectionPage: n, sectionPages: total, band: p.band, slots, next });
  }
  pages.push({ index: pages.length, kind: 'end', template: null, sectionId: null, sectionPage: 0, sectionPages: 0, band: false, slots: [], next: null });
  return pages;
}

/** The binding with `pages` remembered for `grid` (the last two grids are kept). Call it after a layout that used no anchor. */
export function cachePages(binding: EditionBinding, grid: Grid, pages: readonly EditionPage[]): EditionBinding {
  const plan: CachedPage[] = [];
  for (const p of pages) {
    if (p.kind !== 'page' || !p.template || !p.sectionId) continue;
    plan.push({ sectionId: p.sectionId, template: p.template, ids: p.slots.filter((s) => s.storyId !== null).map((s) => s.storyId as string), band: p.band, ...(p.slots.some((s) => s.shelf) ? { shelf: true } : {}) });
  }
  const rest = Object.entries(binding.pageCache ?? {}).filter(([key]) => key !== grid.key);
  const kept = rest.slice(-1);
  return { ...binding, pageCache: Object.fromEntries([...kept, [grid.key, { v: BINDER_VERSION, pages: plan }]]) };
}

/** Story ids in the order a reader meets them (j and k): cover lead, then each page. */
export function storyOrder(pages: readonly EditionPage[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of pages) {
    for (const s of p.slots) {
      if (s.storyId === null || seen.has(s.storyId)) continue;
      seen.add(s.storyId);
      out.push(s.storyId);
    }
  }
  return out;
}

/** The index of the page that holds a story, or -1. */
export function pageOfStory(pages: readonly EditionPage[], id: string): number {
  return pages.findIndex((p) => p.slots.some((s) => s.storyId === id));
}

/** The index of the page whose first story is `id`, or -1. */
export function pageStarting(pages: readonly EditionPage[], id: string): number {
  return pages.findIndex((p) => firstStoryOn(p) === id);
}

/** The first story of a page in focus order (top row, then left), or null on a page without stories. */
export function firstStoryOn(page: EditionPage): string | null {
  return firstStoryOfSlots(page.slots);
}

/** The story the edition's Quote page sets, or null when it has none. */
export function quoteStoryOf(pages: readonly EditionPage[]): string | null {
  for (const p of pages) for (const s of p.slots) if (s.role === 'quote' && s.storyId !== null) return s.storyId;
  return null;
}

/** One summary per section that has pages or stories left, for the chips, the cover tiles and the strip. */
export function sectionSummaries(binding: EditionBinding, pages: readonly EditionPage[], read: ReadonlySet<string>): SectionSummary[] {
  const out: SectionSummary[] = [];
  const leadId = pages.find((p) => p.kind === 'cover')?.slots.find((s) => s.role === 'lead')?.storyId ?? null;
  for (const section of binding.sections) {
    const mine = pages.filter((p) => p.sectionId === section.id);
    const stories = section.storyIds.filter((id) => binding.cards[id]);
    const left = stories.filter((id) => !read.has(id)).length;
    if (mine.length === 0 && left === 0) continue;
    out.push({
      id: section.id,
      kind: section.kind,
      title: section.title,
      folderId: section.folderId,
      count: section.storyIds.length,
      left,
      bestTitle: bestTitleOf(binding, section, read, leadId),
      headlines: headlinesOf(binding, section, leadId),
      headlinesRead: headlineIds(binding, section, leadId).map((id) => read.has(id)),
      minutes: stories.reduce((n, id) => n + binding.cards[id].minutes, 0),
      feeds: [...new Set(stories.map((id) => binding.cards[id].feedTitle))],
      firstPage: mine.length ? mine[0].index : 0,
      pages: mine.length,
    });
  }
  return out;
}
