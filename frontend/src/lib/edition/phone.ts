/**
 * @file phone.ts
 * @description The phone's pages. A phone has two kinds: the front page (the date, the lead under its picture, and the next stories as plain headlines) and a list (a section's name and its stories, one column). Nothing scrolls, so this module decides how many stories a page holds from the estimated height of their headlines, and how tall the front page's picture may be. The numbers here are the ones phonePages.css draws with. Pure.
 * Used by: binder.ts, components/edition/PhonePage.
 */
import { wrapLines } from './fit';
import type { CachedPage, EditionSection, Grid, Slot, SlotRole, StoryCard } from './types';

/** The page's title (36), the line under it (20, 2 px below) and the 16 px before the first story. */
const HEAD_H = 36 + 2 + 20 + 16;

/** A list headline: 17 px on a 22 px line. */
export const ROW_TITLE_PX = 17;
const ROW_TITLE_LH = 22;
/** The most lines any headline takes; a longer one ends in an ellipsis. */
export const TITLE_LINES_MAX = 4;
/** A list row besides its headline: the hairline, the padding (16 each way) and the meta line (18, 5 px below). */
const ROW_CHROME = 1 + 2 * 16 + 5 + 18;
/** The square picture at a row's right, and the gap before it. */
export const THUMB_PX = 68;
const THUMB_GAP = 14;
const ROW_THUMB_MIN = 1 + 2 * 16 + THUMB_PX;
/** A front page headline row besides its headline: the hairline, the padding (13 each way) and the meta line (18, 4 px below). */
const COVER_ROW_CHROME = 1 + 2 * 13 + 4 + 18;

/** The lead's headline sizes, largest first, and the leading of each. */
const LEAD_SIZES = [
  { px: 25, lh: 29 },
  { px: 21, lh: 25 },
] as const;
/** The lines the lead may take at its large size before it steps down. */
const LEAD_LINES = 3;
/** The lead under its picture: 14 px, the headline, then the meta line (18, 7 px below) and the 16 px before the next stories. */
const LEAD_CHROME = 14 + 7 + 18 + 16;

/** The picture is never shorter than this: a lower strip shows nothing. */
export const PICTURE_MIN = 200;
/** The least picture on a stage too short for `PICTURE_MIN` even without other stories. */
const PICTURE_LOW = 120;
/** The picture's height as a share of its width, at most. */
const PICTURE_RATIO = 0.66;
/** The most stories the front page shows under its lead. */
const COVER_EXTRAS = 3;
/** The most stories on a list page: each has a number key. */
const LIST_MAX = 9;

const linesOf = (title: string, widthPx: number, px: number) => Math.max(1, Math.min(TITLE_LINES_MAX, wrapLines(title.trim(), widthPx, px)));

export interface LeadType {
  px: number;
  lh: number;
  lines: number;
}

/** The lead headline's size: large, or a step smaller when it would run past three lines. */
export function leadType(title: string, widthPx: number): LeadType {
  const [large, small] = LEAD_SIZES;
  if (wrapLines(title.trim(), widthPx, large.px) <= LEAD_LINES) return { ...large, lines: linesOf(title, widthPx, large.px) };
  return { ...small, lines: linesOf(title, widthPx, small.px) };
}

/** The estimated height of a list row. */
export function rowHeight(card: StoryCard, widthPx: number): number {
  const text = widthPx - (card.picture ? THUMB_PX + THUMB_GAP : 0);
  const h = ROW_CHROME + linesOf(card.title, text, ROW_TITLE_PX) * ROW_TITLE_LH;
  return card.picture ? Math.max(ROW_THUMB_MIN, h) : h;
}

const coverRowHeight = (card: StoryCard, widthPx: number) => COVER_ROW_CHROME + linesOf(card.title, widthPx, ROW_TITLE_PX) * ROW_TITLE_LH;

/** The picture's height on the front page with these stories under the lead: what the text leaves, up to about two thirds of the width; 0 when that is too little to show. */
export function pictureHeight(grid: Grid, lead: StoryCard, extras: readonly StoryCard[]): number {
  const type = leadType(lead.title, grid.width);
  const text = HEAD_H + LEAD_CHROME + type.lines * type.lh + extras.reduce((h, c) => h + coverRowHeight(c, grid.width), 0);
  const h = Math.min(Math.floor(grid.height - text), Math.round(grid.width * PICTURE_RATIO));
  return h >= PICTURE_LOW ? h : 0;
}

/** How many of `next` (the stories after the lead, in reading order) the front page shows: as many as leave the picture its height. A stage too short for the picture has none, and gives its room to the headlines. */
export function coverExtras(grid: Grid, lead: StoryCard, next: readonly StoryCard[]): number {
  const most = Math.min(COVER_EXTRAS, next.length);
  for (let n = most; n > 0; n--) if (pictureHeight(grid, lead, next.slice(0, n)) >= PICTURE_MIN) return n;
  if (pictureHeight(grid, lead, []) > 0) return 0;
  const type = leadType(lead.title, grid.width);
  let room = grid.height - HEAD_H - LEAD_CHROME - type.lines * type.lh;
  let n = 0;
  while (n < most && (room -= coverRowHeight(next[n], grid.width)) >= 0) n += 1;
  return n;
}

/** How many of `cards`, in order, the next list page takes: as many as fit, but never so many that one story is left alone on the page after. */
export function listTake(grid: Grid, cards: readonly StoryCard[]): number {
  let room = grid.height - HEAD_H;
  let n = 0;
  while (n < cards.length && n < LIST_MAX) {
    room -= rowHeight(cards[n], grid.width);
    if (room < 0 && n > 0) break;
    n += 1;
  }
  return cards.length - n === 1 && n > 2 ? n - 1 : n;
}

/** A section's list pages. An anchor story inside the section starts a page of its own. */
export function planPhoneSection(grid: Grid, section: EditionSection, cards: Readonly<Record<string, StoryCard>>, ids: readonly string[], anchor: string | null): CachedPage[] {
  const pages: CachedPage[] = [];
  const at = anchor === null ? -1 : ids.indexOf(anchor);
  for (const part of at > 0 ? [ids.slice(0, at), ids.slice(at)] : [ids]) {
    let rest = part;
    while (rest.length > 0) {
      const n = listTake(grid, rest.map((id) => cards[id]));
      pages.push({ sectionId: section.id, template: 'briefing', ids: rest.slice(0, n), band: false });
      rest = rest.slice(n);
    }
  }
  return pages;
}

/** One slot per story, in reading order. A phone's page is one column, so the cells only keep the stories in order and number them. */
function slotsOf(grid: Grid, cards: readonly StoryCard[], roleOf: (i: number) => SlotRole): Slot[] {
  return cards.map((card, i) => {
    const role = roleOf(i);
    const lead = role === 'lead' ? leadType(card.title, grid.width) : null;
    const text = grid.width - (role === 'item' && card.picture ? THUMB_PX + THUMB_GAP : 0);
    return {
      storyId: card.id,
      role,
      col: i % grid.cols,
      row: Math.floor(i / grid.cols),
      colSpan: 1,
      rowSpan: 1,
      ...(i < 9 ? { n: i + 1 } : {}),
      fit: { titlePx: lead?.px ?? ROW_TITLE_PX, titleLines: lead?.lines ?? linesOf(card.title, text, ROW_TITLE_PX), dekLines: 0 },
    };
  });
}

/** The front page's slots: the lead, then the stories after it that fit. */
export function phoneCoverSlots(grid: Grid, stories: readonly StoryCard[]): Slot[] {
  const [lead, ...next] = stories;
  if (!lead) return [];
  return slotsOf(grid, [lead, ...next.slice(0, coverExtras(grid, lead, next))], (i) => (i === 0 ? 'lead' : 'side'));
}

/** A list page's slots. */
export const phoneListSlots = (grid: Grid, stories: readonly StoryCard[]): Slot[] => slotsOf(grid, stories, () => 'item');
