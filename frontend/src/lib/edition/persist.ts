/**
 * @file persist.ts
 * @description Today on this device, for offline and a quick start: the server's edition (with this device's own fields), its ETag and what the server said beside it, one JSON value under `KEYS.today`. Loading validates the shape and returns null for anything corrupt. Saving follows the quota ladder: the whole binding, then without the page cache, then without the excerpts, then it gives up quietly. A successful save tells the page with `EDITION_CHANGED` on `window`. Also `fromServer`, which turns the server's edition into the device's, keeping this device's fields while it is the same edition.
 * Used by: stores/edition.
 */
import { KEYS } from '../storage-keys';
import type { CachedPages, EditionAi, EditionBinding, EditionKind, EditionSection, SectionKind, ServerEdition, ShelfQuote, StoryCard, TodayMeta } from './types';

/** Dispatched on `window` after the edition was saved. */
export const EDITION_CHANGED = 'lh:edition-changed';

const KINDS: readonly SectionKind[] = ['top', 'folder', 'long', 'briefing', 'new', 'later'];
const EDITION_KINDS: readonly EditionKind[] = ['morning', 'evening', 'weekend'];
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isStrArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);

function sectionOf(v: unknown): EditionSection | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Partial<EditionSection>;
  if (!isStr(s.id) || !isStr(s.title) || !KINDS.includes(s.kind as SectionKind) || !isStrArray(s.storyIds)) return null;
  return { id: s.id, kind: s.kind as SectionKind, title: s.title, folderId: isStr(s.folderId) ? s.folderId : null, storyIds: s.storyIds };
}

function cardOf(v: unknown): StoryCard | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Partial<StoryCard>;
  if (!isStr(c.id) || !isStr(c.title) || !isStr(c.feedId)) return null;
  return {
    id: c.id,
    feedId: c.feedId,
    feedTitle: isStr(c.feedTitle) ? c.feedTitle : '',
    folderId: isStr(c.folderId) ? c.folderId : null,
    title: c.title,
    excerpt: isStr(c.excerpt) ? c.excerpt : '',
    picture: isStr(c.picture) ? c.picture : null,
    strongPicture: c.strongPicture === true,
    minutes: isNum(c.minutes) ? c.minutes : 0,
    publishedAt: isStr(c.publishedAt) ? c.publishedAt : '',
    url: isStr(c.url) ? c.url : '',
    quote: isStr(c.quote) ? c.quote : null,
    // The story picture's topic words; a card can have none.
    ...(Array.isArray(c.tags) && c.tags.every(isStr) && c.tags.length ? { tags: c.tags } : null),
    ...(isStr(c.folderName) && c.folderName ? { folderName: c.folderName } : null),
    ...(isNum(c.points) ? { points: c.points } : null),
    ...(isNum(c.comments) ? { comments: c.comments } : null),
  };
}

function cacheOf(v: unknown): Record<string, CachedPages> {
  const out: Record<string, CachedPages> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [key, raw] of Object.entries(v as Record<string, unknown>)) {
    const e = raw as Partial<CachedPages> | null;
    if (!e || !isNum(e.v) || !Array.isArray(e.pages)) continue;
    if (!e.pages.every((p) => p && isStr(p.sectionId) && isStr(p.template) && isStrArray(p.ids) && typeof p.band === 'boolean' && (p.shelf === undefined || typeof p.shelf === 'boolean'))) continue;
    out[key] = { v: e.v, pages: e.pages };
  }
  return out;
}

function shelfQuoteOf(v: unknown): ShelfQuote | null {
  const q = v as Partial<ShelfQuote> | null;
  return q && isStr(q.bookId) && isStr(q.highlightId) && isStr(q.text) && isStr(q.bookTitle) && isNum(q.percentage) ? { bookId: q.bookId, highlightId: q.highlightId, text: q.text, bookTitle: q.bookTitle, percentage: q.percentage } : null;
}

/** The editor's note, or null when it is missing or malformed (the edition reads without it). A stored value of
 * another shape also reads as having no note. */
function aiOf(raw: unknown): EditionAi | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Partial<EditionAi>;
  if (!Array.isArray(a.note)) return null;
  const note = a.note.filter((l) => l && isStr(l.text) && isStrArray(l.ids)).map((l) => ({ text: l.text, ids: l.ids, para: isNum(l.para) ? l.para : 0 }));
  return { note, model: isStr(a.model) ? a.model : '', done: a.done === true };
}

/** A binding from parsed JSON, or null when it is not one. */
function bindingOf(b: Partial<EditionBinding> | null): EditionBinding | null {
  try {
    if (!b || b.v !== 1 || !isStr(b.date) || !isNum(b.boundAt) || !isNum(b.seed) || !Array.isArray(b.sections) || !b.cards || typeof b.cards !== 'object') return null;
    const sections: EditionSection[] = [];
    for (const s of b.sections) {
      const ok = sectionOf(s);
      if (!ok) return null;
      sections.push(ok);
    }
    const cards: Record<string, StoryCard> = {};
    for (const [key, raw2] of Object.entries(b.cards)) {
      const card = cardOf(raw2);
      if (!card || String(card.id) !== key) return null;
      cards[card.id] = card;
    }
    // A section may only name stories that have a card.
    if (sections.some((s) => s.storyIds.some((id) => !cards[id]))) return null;
    return {
      v: 1,
      date: b.date,
      boundAt: b.boundAt,
      ...(EDITION_KINDS.includes(b.kind as EditionKind) && b.kind !== 'morning' ? { kind: b.kind as EditionKind } : {}),
      ...(isStr(b.period) ? { period: b.period } : {}),
      ...(isNum(b.since) ? { since: b.since } : {}),
      ...(isStrArray(b.held) && b.held.length > 0 ? { held: b.held } : {}),
      ...(isStr(b.lead) ? { lead: b.lead } : {}),
      ...(b.manual === true ? { manual: true } : {}),
      ...(isNum(b.addedAt) ? { addedAt: b.addedAt } : {}),
      seed: b.seed,
      sections,
      cards,
      opened: isStrArray(b.opened) ? b.opened : [],
      quoteStoryId: isStr(b.quoteStoryId) ? b.quoteStoryId : null,
      ...(shelfQuoteOf(b.shelfQuote) ? { shelfQuote: shelfQuoteOf(b.shelfQuote) as ShelfQuote } : {}),
      anchor: isStr(b.anchor) ? b.anchor : null,
      pageCache: cacheOf(b.pageCache),
      ...(aiOf(b.ai) ? { ai: aiOf(b.ai) as EditionAi } : {}),
    };
  } catch {
    return null;
  }
}

/** What is kept of Today on this device. */
export interface StoredToday {
  binding: EditionBinding;
  /** The ETag of the answer the binding came from: the next check sends it, and an unchanged edition is a 304. */
  etag: string | null;
  meta: TodayMeta | null;
}

const isIdList = (v: unknown): v is { id: string; feedId: string }[] => Array.isArray(v) && v.every((h) => h && isStr(h.id) && isStr(h.feedId));

function metaOf(raw: unknown): TodayMeta | null {
  const m = raw as Partial<TodayMeta> | null;
  if (!m || typeof m !== 'object' || !isNum(m.nextBindAt)) return null;
  return {
    newCount: isNum(m.newCount) ? m.newCount : 0,
    nextBindAt: m.nextBindAt,
    evening: m.evening === true,
    weekend: m.weekend === true,
    finishedFeeds: isStrArray(m.finishedFeeds) ? m.finishedFeeds : [],
    weightedFeeds: isNum(m.weightedFeeds) ? m.weightedFeeds : 0,
    heldForTomorrow: isIdList(m.heldForTomorrow) ? m.heldForTomorrow : [],
  };
}

/** Today as this device last had it, or null when there is none or it is corrupt. */
export function loadToday(): StoredToday | null {
  try {
    const raw = localStorage.getItem(KEYS.today);
    const v = raw ? (JSON.parse(raw) as { binding?: unknown; etag?: unknown; meta?: unknown } | null) : null;
    const binding = v ? bindingOf(v.binding as Partial<EditionBinding> | null) : null;
    return binding ? { binding, etag: isStr(v?.etag) ? v.etag : null, meta: metaOf(v?.meta) } : null;
  } catch {
    return null;
  }
}

/** The binding this device last had, or null. */
export const loadBinding = (): EditionBinding | null => loadToday()?.binding ?? null;

function tryWrite(t: StoredToday): boolean {
  try {
    localStorage.setItem(KEYS.today, JSON.stringify(t));
    return true;
  } catch {
    return false;
  }
}

/** Saves Today. Returns false when even the smallest form does not fit (the edition then lives in memory only). */
export function saveToday(t: StoredToday): boolean {
  const b = t.binding;
  let ok = tryWrite(t);
  if (!ok) ok = tryWrite({ ...t, binding: { ...b, pageCache: {} } });
  if (!ok) {
    const cards: Record<string, StoryCard> = {};
    for (const [id, card] of Object.entries(b.cards)) cards[id] = { ...card, excerpt: '' };
    ok = tryWrite({ ...t, binding: { ...b, pageCache: {}, cards } });
  }
  if (ok) {
    try {
      window.dispatchEvent(new Event(EDITION_CHANGED));
    } catch {
      /* no window: nothing to tell */
    }
  }
  return ok;
}

/** The id an issue goes by: its bind time. Several issues can share a date. */
export const issueIdOf = (b: { boundAt: number }): string => String(b.boundAt);

const sameSections = (a: readonly EditionSection[], b: readonly EditionSection[]) =>
  a.length === b.length && a.every((s, i) => s.id === b[i].id && s.storyIds.length === b[i].storyIds.length && s.storyIds.every((id, j) => id === b[i].storyIds[j]));

/**
 * The device's binding of a server edition. While it is the same edition (`prev` bound at the same time) this device's fields stay: what was opened here, the Quote page's choice, the shelf quote and the reader's place; the page plans stay too unless the sections changed (Add them, a lead, a hold). A story that left the edition leaves the device's fields with it.
 */
export function fromServer(ed: ServerEdition, prev: EditionBinding | null): EditionBinding {
  const same = prev?.boundAt === ed.boundAt ? prev : null;
  const has = (id: string | null | undefined) => id != null && !!ed.cards[id];
  return {
    v: 1,
    date: ed.date,
    boundAt: ed.boundAt,
    ...(ed.kind !== 'morning' ? { kind: ed.kind } : {}),
    ...(ed.period !== ed.date ? { period: ed.period } : {}),
    ...(ed.since ? { since: ed.since } : {}),
    ...(ed.held.length ? { held: ed.held } : {}),
    ...(ed.lead ? { lead: ed.lead } : {}),
    ...(ed.manual ? { manual: true } : {}),
    ...(ed.addedAt ? { addedAt: ed.addedAt } : {}),
    seed: ed.seed,
    sections: ed.sections,
    cards: ed.cards,
    opened: same ? same.opened.filter(has) : [],
    quoteStoryId: same && has(same.quoteStoryId) ? same.quoteStoryId : null,
    ...(same?.shelfQuote ? { shelfQuote: same.shelfQuote } : {}),
    anchor: same && (has(same.anchor) || same.anchor?.startsWith('opener:')) ? same.anchor : null,
    pageCache: same && sameSections(same.sections, ed.sections) ? same.pageCache : {},
    ...(ed.ai ? { ai: ed.ai } : {}),
  };
}
