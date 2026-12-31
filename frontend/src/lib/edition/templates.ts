/**
 * @file templates.ts
 * @description The eight page templates of Today: what each needs from the stories, how many it holds on a grid, where its slots go, and how well it suits a window of stories. Pure. A template never places a slot outside the grid; the text of every slot is fitted by fit.ts, and a story whose title cannot fit makes `place` return null so the binder tries something else.
 * Used by: binder.ts, components/edition.
 */
import { fitSlot, maxLinesOf, maxPxOf } from './fit';
import { spanPx } from './grid';
import { evenTake, listFits, listHeight, LIST_TITLE_LINES } from './list';
import type { Grid, Slot, SlotFit, SlotRole, StoryCard, TemplateId } from './types';

/** The id of the "N more sections" row on the cover; choosing it opens the section menu. */
export const MORE_TILE_ID = '__more';

/** One section the cover lists. */
export interface TileInfo {
  sectionId: string;
  title: string;
  bestTitle: string;
  count: number;
  left: number;
}

export interface PickCtx {
  grid: Grid;
  /** The page starts with a one-row band. */
  band: boolean;
  /** The story this page must start with (the anchor of a resize), else null. */
  start: string | null;
  /** The story whose quote the edition shows, once chosen; a Quote page may only use that one. */
  quoteStoryId: string | null;
  /** An earlier page already holds the edition's quote. */
  quoteUsed: boolean;
  /** The window holds every story the section has left to place, so a short page is fine. */
  tail: boolean;
  /** Stories with a picture in the window. */
  pictures: number;
}

export interface PlaceOpts {
  band: boolean;
  sectionId?: string;
  sectionTitle?: string;
  /** Cover only: one entry per section that has something left (the Cover draws them as rows). */
  tiles?: TileInfo[];
  /** Keep a slot whose title does not fit (the last resort that places every story). */
  force?: boolean;
}

export interface TemplateSpec {
  id: TemplateId;
  /** Cover, Lead and three and Mosaic carry big pictures; two such pages never follow each other. */
  pictureHeavy: boolean;
  /** False for the Cover: its listing shows stories that sit on a later page too. */
  consumes: boolean;
  /** The smallest grid the template is drawn on. */
  minCells: { cols: number; rows: number };
  /** The most stories (tiles on the Cover, teasers on the Opener) the page holds on this grid; 0 when the template is not offered. */
  capacity(grid: Grid, band?: boolean): number;
  /** The fewest stories a full page holds (equal to `capacity` except for Lead and three and Briefing). */
  minCapacity(grid: Grid, band?: boolean): number;
  /** The stories this template takes from the window (the section's next stories, at most 12), the first being the page's lead; null when the window does not suit it. */
  pick(window: readonly StoryCard[], ctx: PickCtx): StoryCard[] | null;
  /** The slots for `picks`, or null when a title cannot be fitted. */
  place(grid: Grid, picks: readonly StoryCard[], opts: PlaceOpts): Slot[] | null;
  /** How well the template suits the picks; the binder adds rhythm and a seeded tie-break. */
  score(picks: readonly StoryCard[], ctx: PickCtx): number;
}

// ---------------------------------------------------------------- layouts

interface Rect { col: number; row: number; colSpan: number; rowSpan: number }
/** A cell; `fitCols` is the width its text is fitted to when that differs from its rect (the phone's Briefing list, whose rows run the page's full width). */
interface Cell { role: SlotRole; rect: Rect; fitCols?: number }
const rect = (col: number, row: number, colSpan: number, rowSpan: number): Rect => ({ col, row, colSpan, rowSpan });

/** `total` cells in `parts` sizes; the extra cells go to the last parts. */
function split(total: number, parts: number): number[] {
  const base = Math.floor(total / parts);
  const extra = total - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i >= parts - extra ? 1 : 0));
}

const rowsOf = (grid: Grid, band: boolean) => grid.rows - (band ? 1 : 0);

/** The most stories Lead and three sets: the lead and up to four sides. */
const LEAD3_MAX = 5;

function layoutLead3(c: number, R: number, k: number): Cell[] | null {
  if (k < 2 || k > LEAD3_MAX || R < 3) return null;
  const sides = k - 1;
  if (c >= 6) {
    const L = Math.ceil(c / 2);
    // Four sides sit two by two beside the lead.
    if (sides === 4) {
      const [w0, w1] = split(c - L, 2);
      const [h0, h1] = split(R, 2);
      return [
        { role: 'lead', rect: rect(0, 0, L, R) },
        { role: 'side', rect: rect(L, 0, w0, h0) },
        { role: 'side', rect: rect(L + w0, 0, w1, h0) },
        { role: 'side', rect: rect(L, h0, w0, h1) },
        { role: 'side', rect: rect(L + w0, h0, w1, h1) },
      ];
    }
    const rows = split(R, sides);
    const cells: Cell[] = [{ role: 'lead', rect: rect(0, 0, L, R) }];
    let y = 0;
    for (const h of rows) {
      cells.push({ role: 'side', rect: rect(L, y, c - L, h) });
      y += h;
    }
    return cells;
  }
  // A narrow grid stacks the sides under the lead, one row each on the phone (two to a row, two rows tall, from 4 columns), so a tall phone page holds four or five stories.
  // Every side row is equally tall; the lead keeps at least 3 rows and takes what is left.
  if (R < 4) return null;
  const perRow = c >= 4 ? 2 : 1;
  const lines = Math.ceil(sides / perRow);
  const h = Math.floor((R - 3) / lines);
  // Half-width sides stacked in more than one line need two rows each: one is too short for their titles.
  if (h < (perRow === 2 && lines > 1 ? 2 : 1)) return null;
  const lr = R - lines * h;
  const cells: Cell[] = [{ role: 'lead', rect: rect(0, 0, c, lr) }];
  let y = lr;
  let left = sides;
  for (let line = 0; line < lines; line++) {
    const n = Math.min(perRow, left);
    let x = 0;
    for (const w of split(c, n)) {
      cells.push({ role: 'side', rect: rect(x, y, w, h) });
      x += w;
    }
    y += h;
    left -= n;
  }
  return cells;
}

function layoutMosaic(c: number, R: number, phone = false): Cell[] | null {
  // The phone: the lead across the top and the four tiles two by two under it, each two rows tall, so every picture is big enough to carry its headline.
  if (phone && c < 4) {
    if (R < 6) return null;
    const lr = R - 4;
    const [w0, w1] = split(c, 2);
    return [
      { role: 'lead', rect: rect(0, 0, c, lr) },
      { role: 'tile', rect: rect(0, lr, w0, 2) },
      { role: 'tile', rect: rect(w0, lr, w1, 2) },
      { role: 'tile', rect: rect(0, lr + 2, w0, 2) },
      { role: 'tile', rect: rect(w0, lr + 2, w1, 2) },
    ];
  }
  if (c < 4 || R < 3) return null;
  const bc = c >= 6 ? Math.ceil(c / 2) : Math.floor(c / 2);
  const [c0, c1] = split(c - bc, 2);
  const [r0, r1] = split(R, 2);
  return [
    { role: 'lead', rect: rect(0, 0, bc, R) },
    { role: 'tile', rect: rect(bc, 0, c0, r0) },
    { role: 'tile', rect: rect(bc + c0, 0, c1, r0) },
    { role: 'tile', rect: rect(bc, r0, c0, r1) },
    { role: 'tile', rect: rect(bc + c0, r0, c1, r1) },
  ];
}

function layoutDuo(c: number, R: number): Cell[] | null {
  if (R < 3) return null;
  if (c >= 4) {
    const [a, b] = split(c, 2);
    return [{ role: 'lead', rect: rect(0, 0, a, R) }, { role: 'lead', rect: rect(a, 0, b, R) }];
  }
  if (R < 4) return null;
  const [a, b] = split(R, 2);
  return [{ role: 'lead', rect: rect(0, 0, c, a) }, { role: 'lead', rect: rect(0, a, c, b) }];
}

const layoutSingle = (role: SlotRole, c: number, R: number): Cell[] | null => (R < 3 ? null : [{ role, rect: rect(0, 0, c, R) }]);

const briefingCols = (c: number) => (c >= 6 ? 3 : c >= 4 ? 2 : 1);
/** The phone's Briefing is one list of short rows (headline and a meta line), about one and a half to a grid row. */
const phoneList = (c: number, phone: boolean) => phone && c < 4;
/** A phone's list holds a line per cell at most (how many fill the page is the list's own rule, lib/edition/list). */
const briefingMax = (c: number, R: number, phone = false) => (phoneList(c, phone) ? c * R : Math.min(9, briefingCols(c) * R));
/** The fewest stories a Briefing page lists; fewer fill the page as tiles. A phone's list starts at a grid row's worth of rows, so a short list never leaves half the page empty. */
const briefingMin = (c: number, R: number, phone = false) => Math.min(phoneList(c, phone) ? R : c >= 4 ? 5 : 3, briefingMax(c, R, phone));

function layoutBriefing(c: number, R: number, k: number, phone = false, pairs = true, listAll = false): Cell[] | null {
  if (R < 3 || k < 1 || k > briefingMax(c, R, phone)) return null;
  // The phone's list: PageView draws the items as one column in order; their cells only number them and keep them apart, row by row across the columns. Stories without pictures are a list however few they are: as tiles they would be empty boxes.
  if (phoneList(c, phone) && (k >= briefingMin(c, R, phone) || listAll)) {
    return Array.from({ length: k }, (_, i) => ({ role: 'item' as const, rect: rect(i % c, Math.floor(i / c), 1, 1), fitCols: c }));
  }
  // Fewer stories than a Briefing page holds (a section's last few): each is a picture tile filling its tall cell, never a line at the top of an empty one.
  const role: SlotRole = k < briefingMin(c, R, phone) ? 'side' : 'item';
  // The phone's last three to five: picture cards two by two (small tiles), a full-width tile over them for three and under them for five.
  if (pairs && phoneList(c, phone) && role === 'side' && k >= 3 && k <= 5 && c >= 2) {
    const [w0, w1] = split(c, 2);
    const pairRows = k === 4 ? split(R, 2) : [2, 2];
    const wide = R - pairRows[0] - pairRows[1];
    if (k === 4 || wide >= 1) {
      const top = k === 3 ? wide : 0;
      const cells: Cell[] = [];
      if (k === 3) cells.push({ role, rect: rect(0, 0, c, wide) });
      const pairs = k === 3 ? 1 : 2;
      let y = top;
      for (let p = 0; p < pairs; p++) {
        const hRows = k === 3 ? R - wide : pairRows[p];
        cells.push({ role: 'tile', rect: rect(0, y, w0, hRows) }, { role: 'tile', rect: rect(w0, y, w1, hRows) });
        y += hRows;
      }
      if (k === 5) cells.push({ role, rect: rect(0, y, c, R - y) });
      return cells;
    }
  }
  const ncols = Math.min(briefingCols(c), k);
  const widths = split(c, ncols);
  const cells: Cell[] = [];
  let x = 0;
  for (let j = 0; j < ncols; j++) {
    const m = Math.floor(k / ncols) + (j < k % ncols ? 1 : 0);
    let y = 0;
    for (const h of split(R, m)) {
      cells.push({ role, rect: rect(x, y, widths[j], h) });
      y += h;
    }
    x += widths[j];
  }
  return cells;
}

/** Three tiles, two on a short two-column grid. */
const openerTeasers = (c: number, R: number) => (c >= 3 || R >= 6 ? 3 : 2);
/** The phone's Opener sets a mostly text section as a list under its band (lib/edition/list), instead of three tiles with room for pictures they do not have: this many grid rows under the head. */
const openerRows = (grid: Grid) => (grid.phone && grid.cols < 3 && grid.rows >= 6 ? grid.rows - openerHeadRows(grid.cols, grid.rows) : 0);
const fewPictures = (window: readonly StoryCard[], n: number) => window.slice(0, n).filter((c) => c.picture).length < 2;

/** Whether the phone's Opener lists these stories (the section's first few are mostly without pictures). */
const openerLists = (grid: Grid, window: readonly StoryCard[]) => openerRows(grid) > 0 && fewPictures(window, openerRows(grid));

/** How many of a section's stories (`window`: all that are left of it, in order) its Opener takes: on the phone a mostly text section's list, as many lines as fill the page under the band and shared evenly with the section's later pages; else its tiles. */
export function openerTake(grid: Grid, window: readonly StoryCard[]): number {
  if (!openerLists(grid, window)) return openerTeasers(grid.cols, grid.rows);
  const fit = listFits(grid, window.map((c) => c.title), listHeight(grid, true), openerRows(grid) * grid.cols);
  return evenTake(fit, window.length);
}
/** The head's rows: about 40 % of the page, one row on a tall narrow grid (the phone), where the name needs no more and the tiles take the rest. */
const openerHeadRows = (c: number, R: number) => (c < 3 && R >= 6 ? 1 : Math.max(1, Math.min(Math.round(R * 0.4), R - 2)));

function layoutOpener(c: number, R: number, k: number, list = false): Cell[] | null {
  if (R < 3 || k < 1) return null;
  const hr = openerHeadRows(c, R);
  const cells: Cell[] = [{ role: 'section', rect: rect(0, 0, c, hr) }];
  // The phone's list under the band: as the Briefing's, the cells only number the lines.
  if (list) {
    if (k > (R - hr) * c) return null;
    for (let i = 0; i < k; i++) cells.push({ role: 'item', rect: rect(i % c, hr + Math.floor(i / c), 1, 1), fitCols: c });
    return cells;
  }
  const area = R - hr;
  if (c >= 3) {
    let x = 0;
    for (const w of split(c, k)) {
      cells.push({ role: 'teaser', rect: rect(x, hr, w, area) });
      x += w;
    }
  } else {
    let y = hr;
    for (const h of split(area, k)) {
      cells.push({ role: 'teaser', rect: rect(0, y, c, h) });
      y += h;
    }
  }
  return cells;
}

const coverTiles = (c: number) => (c >= 6 ? 6 : c >= 4 ? 4 : 2);

/** The lead (when there is one) and the one block that holds "In today's edition": the right third on a wide stage, the lower half on a narrow one. The block is a single slot; the Cover lays its rows out inside it. */
function layoutCover(c: number, R: number, hasList: boolean, hasLead: boolean): Cell[] {
  const cells: Cell[] = [];
  if (!hasLead) return hasList ? [{ role: 'section', rect: rect(0, 0, c, R) }] : cells;
  if (!hasList) return [{ role: 'lead', rect: rect(0, 0, c, R) }];
  if (c >= 4) {
    const tc = c >= 6 ? 3 : 2;
    cells.push({ role: 'lead', rect: rect(0, 0, c - tc, R) });
    cells.push({ role: 'section', rect: rect(c - tc, 0, tc, R) });
  } else {
    const lr = R <= 3 ? 2 : Math.floor(R / 2);
    cells.push({ role: 'lead', rect: rect(0, 0, c, lr) });
    cells.push({ role: 'section', rect: rect(0, lr, c, R - lr) });
  }
  return cells;
}

// ---------------------------------------------------------------- slots

/** Padding inside a slot of each role, in px, taken off before the text is fitted. */
const PAD: Record<SlotRole, number> = { lead: 16, side: 12, tile: 10, item: 8, teaser: 10, quote: 24, section: 10 };

interface Fill { cell: Cell; card?: StoryCard; text?: string; dek?: string; sectionId?: string }

function fitOf(grid: Grid, cell: Cell, title: string, dek: string): SlotFit & { ok: boolean } {
  const { w, h } = spanPx(grid, cell.fitCols ?? cell.rect.colSpan, cell.rect.rowSpan);
  const pad = PAD[cell.role] * 2;
  const r = fitSlot({ widthPx: w - pad, heightPx: h - pad, title, dek, role: cell.role, maxPx: maxPxOf(cell.role, !!grid.phone), maxLines: cell.fitCols ? LIST_TITLE_LINES : maxLinesOf(cell.role, !!grid.phone) });
  return { ok: r.ok, titlePx: r.titlePx, titleLines: r.titleLines, dekLines: r.dekLines };
}

/** Puts fills on the grid (below the band when there is one), fits their text and numbers the stories in focus order. */
function build(grid: Grid, band: boolean, fills: Fill[], force: boolean | undefined): Slot[] | null {
  const r0 = band ? 1 : 0;
  const slots: Slot[] = [];
  for (const f of fills) {
    const { cell, card } = f;
    const title = f.text ?? (cell.role === 'quote' ? (card?.quote ?? card?.title ?? '') : (card?.title ?? ''));
    const dek = f.dek ?? (card && cell.role !== 'quote' ? card.excerpt : '');
    const fit = fitOf(grid, cell, title, dek);
    if (!fit.ok && !force) return null;
    slots.push({
      storyId: card ? card.id : null,
      ...(f.sectionId !== undefined ? { sectionId: f.sectionId } : {}),
      role: cell.role,
      col: cell.rect.col,
      row: cell.rect.row + r0,
      colSpan: cell.rect.colSpan,
      rowSpan: cell.rect.rowSpan,
      fit: { titlePx: fit.titlePx, titleLines: fit.titleLines, dekLines: fit.dekLines },
    });
  }
  const order = slots.filter((s) => s.storyId !== null).sort((a, b) => a.row - b.row || a.col - b.col);
  order.forEach((s, i) => {
    if (i < 9) s.n = i + 1;
  });
  return slots;
}

/** The story at the first position (top, then left) among the slots, ignoring tiles and headers. */
export function firstStoryOfSlots(slots: readonly Slot[]): string | null {
  let best: Slot | null = null;
  for (const s of slots) {
    if (s.storyId === null) continue;
    if (!best || s.row < best.row || (s.row === best.row && s.col < best.col)) best = s;
  }
  return best ? best.storyId : null;
}

const fills = (cells: Cell[], picks: readonly StoryCard[]): Fill[] => cells.map((cell, i) => ({ cell, card: picks[i] }));

// ---------------------------------------------------------------- picking

const STOP = new Set(['about', 'after', 'again', 'also', 'been', 'from', 'have', 'into', 'just', 'more', 'most', 'over', 'than', 'that', 'their', 'there', 'they', 'this', 'what', 'when', 'where', 'which', 'while', 'with', 'will', 'your', 'could', 'would', 'should']);
const wordsOf = (title: string): Set<string> =>
  new Set(title.toLowerCase().split(/[^a-z0-9À-￿]+/).filter((w) => w.length >= 4 && !STOP.has(w)));

/** Overlap of the significant words of two titles, 0 to 1. */
export function titleOverlap(a: string, b: string): number {
  const wa = wordsOf(a);
  const wb = wordsOf(b);
  if (wa.size === 0 || wb.size === 0) return 0;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared += 1;
  return shared / (wa.size + wb.size - shared);
}

const at = (grid: Grid, band: boolean) => rowsOf(grid, band);
const time = (c: StoryCard) => Date.parse(c.publishedAt) || 0;
const hasDek = (c: StoryCard) => c.excerpt.trim().length > 0;
const littleText = (ctx: PickCtx) => (ctx.pictures < 2 ? 1 : 0);

function maxCapacity(layout: (k: number) => Cell[] | null, from: number): number {
  for (let k = from; k >= 1; k--) if (layout(k)) return k;
  return 0;
}

// ---------------------------------------------------------------- the templates

const cover: TemplateSpec = {
  id: 'cover',
  pictureHeavy: true,
  consumes: false,
  minCells: { cols: 2, rows: 3 },
  capacity: (g) => coverTiles(g.cols),
  minCapacity: (g) => coverTiles(g.cols),
  pick: (w) => (w[0] ? [w[0]] : null),
  place(grid, picks, opts) {
    const cells = layoutCover(grid.cols, grid.rows, (opts.tiles ?? []).length > 0, picks.length > 0);
    // The list block is one slot with no story and no section; the Cover draws the sections' rows inside it.
    const out: Fill[] = cells.map((cell) => (cell.role === 'lead' ? { cell, card: picks[0] } : { cell, text: '' }));
    return build(grid, false, out, true);
  },
  score: () => 0,
};

const opener: TemplateSpec = {
  id: 'opener',
  pictureHeavy: false,
  consumes: true,
  minCells: { cols: 2, rows: 3 },
  capacity: (g) => Math.max(openerTeasers(g.cols, g.rows), openerRows(g) * g.cols),
  minCapacity: (g) => openerTeasers(g.cols, g.rows),
  pick(w, ctx) {
    if (!w.length) return null;
    return w.slice(0, openerTake(ctx.grid, w));
  },
  place(grid, picks, opts) {
    const list = openerLists(grid, picks);
    const cells = layoutOpener(grid.cols, grid.rows, list ? picks.length : Math.min(picks.length, openerTeasers(grid.cols, grid.rows)), list);
    if (!cells) return null;
    const out: Fill[] = cells.map((cell, i) =>
      i === 0 ? { cell, sectionId: opts.sectionId, text: opts.sectionTitle ?? '' } : { cell, card: picks[i - 1], sectionId: opts.sectionId },
    );
    return build(grid, false, out, opts.force);
  },
  score: () => 0,
};

const lead3: TemplateSpec = {
  id: 'lead3',
  pictureHeavy: true,
  consumes: true,
  minCells: { cols: 2, rows: 4 },
  capacity: (g, band = false) => maxCapacity((k) => layoutLead3(g.cols, at(g, band), k), LEAD3_MAX),
  minCapacity: (g, band = false) => (layoutLead3(g.cols, at(g, band), 2) ? 2 : 0),
  pick(window, ctx) {
    const n = lead3.capacity(ctx.grid, ctx.band);
    if (n < 2) return null;
    const lead = ctx.start != null ? (window[0]?.picture ? window[0] : undefined) : (window.find((c) => c.strongPicture) ?? window.find((c) => c.picture));
    if (!lead) return null;
    const sides = window.filter((c) => c !== lead).slice(0, n - 1);
    return sides.length ? [lead, ...sides] : null;
  },
  place(grid, picks, opts) {
    const cells = layoutLead3(grid.cols, rowsOf(grid, opts.band), picks.length);
    return cells ? build(grid, opts.band, fills(cells, picks), opts.force) : null;
  },
  score(picks, ctx) {
    const n = lead3.capacity(ctx.grid, ctx.band);
    const sidePics = picks.slice(1).filter((c) => c.picture).length;
    return (1 + (picks[0]?.strongPicture ? 0.2 : 0) + 0.05 * sidePics) * (picks.length / Math.max(1, n));
  },
};

const mosaic: TemplateSpec = {
  id: 'mosaic',
  pictureHeavy: true,
  consumes: true,
  // 4 x 3, or 2 x 6 on the phone.
  minCells: { cols: 4, rows: 3 },
  capacity: (g, band = false) => (layoutMosaic(g.cols, at(g, band), g.phone) ? 5 : 0),
  minCapacity: (g, band = false) => (layoutMosaic(g.cols, at(g, band), g.phone) ? 5 : 0),
  pick(window, ctx) {
    if (mosaic.capacity(ctx.grid, ctx.band) === 0) return null;
    const pictured = window.filter((c) => c.picture);
    if (ctx.start != null) {
      if (!window[0]?.picture) return null;
      const rest = pictured.filter((c) => c !== window[0]).slice(0, 4);
      return rest.length === 4 ? [window[0], ...rest] : null;
    }
    if (pictured.length < 5) return null;
    const five = pictured.slice(0, 5);
    // The big tile is the most recent one.
    const big = five.reduce((best, c) => (time(c) > time(best) ? c : best), five[0]);
    return [big, ...five.filter((c) => c !== big)];
  },
  place(grid, picks, opts) {
    const cells = layoutMosaic(grid.cols, rowsOf(grid, opts.band), grid.phone);
    return cells && picks.length === 5 ? build(grid, opts.band, fills(cells, picks), opts.force) : null;
  },
  score: (picks) => 1.2 + (picks.every((c) => c.strongPicture) ? 0.1 : 0),
};

const spotlight: TemplateSpec = {
  id: 'spotlight',
  pictureHeavy: false,
  consumes: true,
  minCells: { cols: 2, rows: 3 },
  capacity: (g, band = false) => (layoutSingle('lead', g.cols, at(g, band)) ? 1 : 0),
  minCapacity: (g, band = false) => (layoutSingle('lead', g.cols, at(g, band)) ? 1 : 0),
  pick(window, ctx) {
    if (spotlight.capacity(ctx.grid, ctx.band) === 0) return null;
    const c = ctx.start != null ? (window[0] && window[0].minutes >= 12 ? window[0] : undefined) : window.find((x) => x.minutes >= 12);
    return c ? [c] : null;
  },
  place(grid, picks, opts) {
    const cells = layoutSingle('lead', grid.cols, rowsOf(grid, opts.band));
    return cells && picks.length === 1 ? build(grid, opts.band, fills(cells, picks), opts.force) : null;
  },
  score: (picks) => 0.9 + Math.min(0.3, (picks[0]?.minutes ?? 0) / 100) + (picks[0]?.picture ? 0.1 : 0),
};

const duo: TemplateSpec = {
  id: 'duo',
  pictureHeavy: false,
  consumes: true,
  minCells: { cols: 2, rows: 4 },
  capacity: (g, band = false) => (layoutDuo(g.cols, at(g, band)) ? 2 : 0),
  minCapacity: (g, band = false) => (layoutDuo(g.cols, at(g, band)) ? 2 : 0),
  pick(window, ctx) {
    if (duo.capacity(ctx.grid, ctx.band) === 0) return null;
    let best: [number, number] | null = null;
    let bestScore = -1;
    for (let i = 0; i < window.length; i++) {
      if (!hasDek(window[i])) continue;
      if (ctx.start != null && i > 0) break;
      for (let j = i + 1; j < window.length; j++) {
        if (!hasDek(window[j])) continue;
        // A pair of the same kind (both with a picture, or both without) reads as a pair; a text-only tile beside a full picture looks like a page with a hole in it.
        const s = titleOverlap(window[i].title, window[j].title) + (!!window[i].picture === !!window[j].picture ? 0.3 : 0);
        if (s > bestScore) {
          bestScore = s;
          best = [i, j];
        }
      }
    }
    return best ? [window[best[0]], window[best[1]]] : null;
  },
  place(grid, picks, opts) {
    const cells = layoutDuo(grid.cols, rowsOf(grid, opts.band));
    return cells && picks.length === 2 ? build(grid, opts.band, fills(cells, picks), opts.force) : null;
  },
  // On a narrow grid (the phone) a Duo is a whole page for two stories: a text-heavy window goes to a Briefing there, unless the two belong together.
  score: (picks, ctx) => 0.7 + (picks.length === 2 && titleOverlap(picks[0].title, picks[1].title) >= 0.2 ? 0.5 : 0) + (ctx.grid.cols >= 4 ? littleText(ctx) : 0),
};

/** The slots of a Quote page that sets the reader's own highlight (no story behind it). Null when the text does not fit and `force` is off. */
export function shelfQuoteSlots(grid: Grid, text: string, opts: { band: boolean; force?: boolean }): Slot[] | null {
  const cells = layoutSingle('quote', grid.cols, rowsOf(grid, opts.band));
  if (!cells) return null;
  const slots = build(grid, opts.band, cells.map((cell) => ({ cell, text })), opts.force);
  return slots ? slots.map((s) => ({ ...s, shelf: true })) : null;
}

const quote: TemplateSpec = {
  id: 'quote',
  pictureHeavy: false,
  consumes: true,
  minCells: { cols: 2, rows: 3 },
  capacity: (g, band = false) => (layoutSingle('quote', g.cols, at(g, band)) ? 1 : 0),
  minCapacity: (g, band = false) => (layoutSingle('quote', g.cols, at(g, band)) ? 1 : 0),
  pick(window, ctx) {
    if (ctx.quoteUsed || quote.capacity(ctx.grid, ctx.band) === 0) return null;
    const ok = (c: StoryCard) => !!c.quote && (ctx.quoteStoryId == null || c.id === ctx.quoteStoryId);
    const c = ctx.start != null ? (window[0] && ok(window[0]) ? window[0] : undefined) : window.find(ok);
    return c ? [c] : null;
  },
  place(grid, picks, opts) {
    const cells = layoutSingle('quote', grid.cols, rowsOf(grid, opts.band));
    return cells && picks.length === 1 ? build(grid, opts.band, fills(cells, picks), opts.force) : null;
  },
  score: (_picks, ctx) => 0.9 + littleText(ctx),
};

const briefing: TemplateSpec = {
  id: 'briefing',
  pictureHeavy: false,
  consumes: true,
  minCells: { cols: 2, rows: 3 },
  capacity: (g, band = false) => (at(g, band) >= 3 ? briefingMax(g.cols, at(g, band), g.phone) : 0),
  minCapacity: (g, band = false) => (at(g, band) >= 3 ? briefingMin(g.cols, at(g, band), g.phone) : 0),
  pick(window, ctx) {
    const cap = briefing.capacity(ctx.grid, ctx.band);
    if (cap === 0 || window.length === 0) return null;
    let n = Math.min(cap, window.length);
    const lead = ctx.start != null ? window[0] : undefined;
    const rest = window.filter((c) => c !== lead);
    // Short ones and picture-less ones first; the rest follow in order.
    const short = rest.filter((c) => c.minutes < 3 || !c.picture);
    const others = rest.filter((c) => !(c.minutes < 3 || !c.picture));
    const ordered = [...(lead ? [lead] : []), ...short, ...others];
    // The phone's list takes as many lines as fill the page, shared evenly with the section's later list pages when this window is the section's end.
    if (phoneList(ctx.grid.cols, !!ctx.grid.phone)) {
      const fit = listFits(ctx.grid, ordered.map((c) => c.title), listHeight(ctx.grid, ctx.band), cap);
      n = ctx.tail ? evenTake(fit, ordered.length) : fit;
    }
    if (n < briefing.minCapacity(ctx.grid, ctx.band) && !ctx.tail) return null;
    return ordered.slice(0, n);
  },
  place(grid, picks, opts) {
    const R = rowsOf(grid, opts.band);
    const listAll = !!grid.phone && picks.filter((c) => c.picture).length < 2;
    const cells = layoutBriefing(grid.cols, R, picks.length, grid.phone, true, listAll);
    // A headline too long for a half-width card on the phone puts the last few in full-width tiles instead.
    const paired = cells ? build(grid, opts.band, fills(cells, picks), false) : null;
    if (paired) return paired;
    const single = layoutBriefing(grid.cols, R, picks.length, grid.phone, false, listAll);
    return single ? build(grid, opts.band, fills(single, picks), opts.force) : null;
  },
  score(picks, ctx) {
    const cap = Math.max(1, briefing.capacity(ctx.grid, ctx.band));
    const shorts = picks.filter((c) => c.minutes < 3 || !c.picture).length;
    return 0.3 + 0.05 * shorts + 0.2 * (picks.length / cap) + littleText(ctx);
  },
};

/** The templates by id. */
export const TEMPLATES: Record<TemplateId, TemplateSpec> = { cover, opener, lead3, mosaic, spotlight, duo, quote, briefing };

/** The templates a section page may be set in, in the order the binder tries them. */
export const PAGE_TEMPLATES: readonly TemplateId[] = ['lead3', 'mosaic', 'spotlight', 'quote', 'duo', 'briefing'];

/** The rhythm of a section: opening, then a lead, then something to sit with, then a quick close. */
export const RHYTHM_PHASE: Record<TemplateId, number> = { cover: -1, opener: 0, lead3: 1, mosaic: 1, spotlight: 2, quote: 2, duo: 2, briefing: 3 };
