/**
 * @file fit.ts
 * @description Fitting text to a slot. The largest size in the role's range (on the phone capped by PHONE_MAX, so a headline never crowds out its picture) whose estimated title lines fit wins; the dek gets the lines that are left, else none. A title is never clamped: if it cannot fit at the smallest size, the slot is not ok and the binder tries something else. Pure; widths are estimated at 0.55 em per character of Geist 650 to 700 (a little wide, so a title never overflows). Headlines run about 14 to 40 px, the lead up to 44.
 * Used by: templates.ts, components/edition.
 */
import type { SlotRole } from './types';

export interface RoleFit {
  min: number;
  max: number;
  /** The most title lines the role allows. */
  maxLines: number;
  /** The most dek lines the role allows (0: this role has no dek). */
  maxDekLines: number;
  /** The dek size (Literata roman, 13 to 16 px). */
  dekPx: number;
}

/** Size ranges and line limits by role. */
export const ROLE_FIT: Record<SlotRole, RoleFit> = {
  lead: { min: 24, max: 44, maxLines: 5, maxDekLines: 3, dekPx: 16 },
  side: { min: 15, max: 28, maxLines: 4, maxDekLines: 2, dekPx: 14 },
  tile: { min: 14, max: 24, maxLines: 4, maxDekLines: 0, dekPx: 13 },
  item: { min: 13.5, max: 16, maxLines: 2, maxDekLines: 0, dekPx: 13 },
  teaser: { min: 14, max: 22, maxLines: 3, maxDekLines: 0, dekPx: 13 },
  quote: { min: 20, max: 34, maxLines: 8, maxDekLines: 0, dekPx: 14 },
  section: { min: 14, max: 26, maxLines: 4, maxDekLines: 0, dekPx: 13 },
};

/** The phone's largest headline size by role: a tile on a 2-column grid shows its picture and an excerpt before its headline grows. Never below the role's `min`. */
export const PHONE_MAX: Partial<Record<SlotRole, number>> = { lead: 24, side: 18, tile: 16, teaser: 18, item: 14.5 };

/** The phone's most headline lines by role: a half-width card takes a fifth line at its small size rather than give up its picture. */
export const PHONE_MAX_LINES: Partial<Record<SlotRole, number>> = { tile: 5 };

/** The most headline lines for `role`, on the phone or not. */
export const maxLinesOf = (role: SlotRole, phone: boolean): number => (phone ? PHONE_MAX_LINES[role] : undefined) ?? ROLE_FIT[role].maxLines;

/** The largest headline size for `role`, on the phone or not. */
export const maxPxOf = (role: SlotRole, phone: boolean): number => {
  const r = ROLE_FIT[role];
  const cap = phone ? PHONE_MAX[role] : undefined;
  return cap !== undefined ? Math.max(r.min, Math.min(r.max, cap)) : r.max;
};

/** Em per character used to estimate a line's width. */
export const EM_PER_CHAR = 0.55;
export const TITLE_LINE_HEIGHT = 1.05;
export const DEK_LINE_HEIGHT = 1.45;
/** Space between the title and the dek, in px. */
const TITLE_DEK_GAP = 6;
const SIZE_STEP = 0.5;

export interface FitInput {
  widthPx: number;
  heightPx: number;
  title: string;
  dek?: string;
  role: SlotRole;
  /** A largest size below the role's own (the phone's, from `maxPxOf`). */
  maxPx?: number;
  /** More lines than the role's own (the phone's, from `maxLinesOf`). */
  maxLines?: number;
}

export interface FitResult {
  ok: boolean;
  titlePx: number;
  titleLines: number;
  dekLines: number;
}

/** How many lines `text` takes in a box `widthPx` wide at `px`, breaking at spaces (a word longer than a line is broken). */
export function wrapLines(text: string, widthPx: number, px: number): number {
  const perLine = Math.max(1, Math.floor(widthPx / (px * EM_PER_CHAR)));
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 0;
  let lines = 1;
  let used = 0;
  for (const word of words) {
    let len = word.length;
    if (used > 0 && used + 1 + len <= perLine) {
      used += 1 + len;
      continue;
    }
    if (used > 0) {
      lines += 1;
    }
    while (len > perLine) {
      lines += 1;
      len -= perLine;
    }
    used = len;
  }
  return lines;
}

/**
 * Picks the title size and the dek lines for a slot. `ok` is false when the title does not fit at the role's smallest size, or needs more lines than the role allows; the result then holds the smallest size.
 * `widthPx` and `heightPx` are the room for text (the slot without its padding).
 */
export function fitSlot({ widthPx, heightPx, title, dek = '', role, maxPx, maxLines }: FitInput): FitResult {
  const r = ROLE_FIT[role];
  const top = maxPx !== undefined ? Math.max(r.min, Math.min(r.max, maxPx)) : r.max;
  const clean = title.trim();
  if (widthPx <= 0 || heightPx <= 0) return { ok: false, titlePx: r.min, titleLines: wrapLines(clean, Math.max(widthPx, 1), r.min), dekLines: 0 };
  for (let px = top; px >= r.min - 1e-9; px -= SIZE_STEP) {
    const lines = wrapLines(clean, widthPx, px);
    if (lines > (maxLines ?? r.maxLines)) continue;
    const used = lines * px * TITLE_LINE_HEIGHT;
    if (used > heightPx + 1e-6) continue;
    return { ok: true, titlePx: px, titleLines: lines, dekLines: dekLinesFor(dek, widthPx, heightPx - used - TITLE_DEK_GAP, r) };
  }
  return { ok: false, titlePx: r.min, titleLines: wrapLines(clean, widthPx, r.min), dekLines: 0 };
}

function dekLinesFor(dek: string, widthPx: number, roomPx: number, r: RoleFit): number {
  if (r.maxDekLines === 0 || !dek.trim() || roomPx <= 0) return 0;
  const fits = Math.floor(roomPx / (r.dekPx * DEK_LINE_HEIGHT));
  if (fits < 1) return 0;
  return Math.min(r.maxDekLines, fits, wrapLines(dek, widthPx, r.dekPx));
}
