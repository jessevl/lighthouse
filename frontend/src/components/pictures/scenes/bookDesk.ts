/**
 * @file bookDesk.ts
 * @description The reading desk: six things on one floating slab, no walls and no floor. The open book at your progress, its pages read on the left and the rest on the right, with a coral ribbon; a short case with one slot for each book of the year's goal, finished books standing in their slots in finish order; the pile of books you have not started; a candle lit once you have read today; a desk lamp whose head turns toward the pointer; and a free-standing window with the harbour at this hour.
 * The case is built back to front from true boxes: the back, the left panel, each shelf board spanning exactly between the two side panels, the books of a shelf (inside its gap and its depth), the board above, and last the near side panel. Up to 12 slots stand on one shelf, more on two. A book under the pointer tips forward; a page turns when the progress rises; a newly finished book slides into its slot.
 *
 * Used by: Pictures (BookDeskCanvas).
 */
import { hash, material, type Clay } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import type { HueName } from '@frameer/lib/hues';
import { ONE_SHELF_MAX, type BookDeskModel } from '@/lib/pictures/bookDesk';
import { flame } from '@frameer/clay/draw';
import { clayFor, softGlow } from '../draw';
import type { LhFrame } from '../frame';
import { clayHue } from '@frameer/clay/clayHue';
import { PAGE_CREAM, PAGE_LIGHT } from './colours';
import { aimOf, deskLamp, dusk, ease, floatingWindow, isLate, slab, woodOf, type DeskLive } from './vignette';

/** The case: x from 0 to 1.16 with side panels `t` thick, y from -0.76 `d` deep, standing on the slab (z 0.14), boards `bt` thick. */
export const CASE = { x0: 0, x1: 1.16, t: 0.05, y0: -0.76, d: 0.3, z0: 0.14, bt: 0.05 } as const;
/** A book stands this deep and this far from the back, so it sits inside the shelf and a tip of `TIP_MAX` stays inside the front edge. */
export const BOOK = { d: 0.2, inset: 0.04 } as const;
export const TIP_MAX = 0.06;
/** The near side panel stands in front of the shelf and hides this much of its right end in the picture, so the slots stop short of it and the last book is never cut. */
const NEAR_PANEL_SHADOW = 0.07;
/** The clear height of a shelf: one shelf is tall, two are half that. */
const GAP_ONE = 0.61;
const GAP_TWO = 0.3;

export interface CaseGeometry {
  rows: 1 | 2;
  /** Slots on one shelf. */
  perRow: number;
  /** x where the shelf's inside starts and ends: exactly between the side panels. */
  ix0: number;
  ix1: number;
  slot: number;
  /** The clear height of a shelf. */
  gap: number;
  /** The z of each shelf's floor. */
  floors: number[];
  /** The z of the top of the case's top board's underside, and the case's full height. */
  top: number;
}

/** Where everything of the case is, from how many slots it has. Pure: the drawing and its tests read the same numbers. */
export function caseGeometry(slots: number): CaseGeometry {
  const rows = slots > ONE_SHELF_MAX ? 2 : 1;
  const gap = rows === 1 ? GAP_ONE : GAP_TWO;
  const floor0 = CASE.z0 + CASE.bt;
  const floors = Array.from({ length: rows }, (_, r) => floor0 + r * (gap + CASE.bt));
  const ix0 = CASE.x0 + CASE.t;
  const ix1 = CASE.x1 - CASE.t;
  const perRow = Math.ceil(slots / rows);
  return { rows, perRow, ix0, ix1, slot: (ix1 - NEAR_PANEL_SHADOW - ix0) / perRow, gap, floors, top: floor0 + rows * gap + (rows - 1) * CASE.bt };
}

/** A slot's book: its box in the case (x, width, height) on its shelf. */
export function slotBox(g: CaseGeometry, i: number): { x: number; w: number; h: number; z: number } {
  const row = Math.floor(i / g.perRow);
  const col = i % g.perRow;
  const room = g.gap - 0.02;
  const h = Math.min(room, g.rows === 1 ? 0.42 + hash(i * 3.7) * 0.12 : 0.22 + hash(i * 3.7) * 0.06);
  return { x: g.ix0 + col * g.slot + g.slot * 0.1, w: g.slot * 0.8, h, z: g.floors[row] ?? g.floors[0] ?? 0 };
}

/** Timestamps (performance.now) of the events the desk is playing: a page turn, a spine sliding in, a book dropping on the pile. */
export interface DeskEvents {
  turnAt: number;
  spineAt: number;
  pileAt: number;
}

export interface BookDeskOptions {
  /** Feeds are being fetched: the far lighthouse in the window is lit. */
  fetching: boolean;
}

const hueMid = (name: HueName, f: LhFrame): string => clayHue(name, f.pal, f.eink).mid;
const PILE_HUES: readonly HueName[] = ['red', 'purple', 'brown', 'teal', 'blue', 'orange', 'gray', 'pink', 'green'];

/** Draws the desk framed; returns true while something is moving (a tip, a turn, a slide, the lamp, the flame). */
export function drawBookDesk(ctx: CanvasRenderingContext2D, f: LhFrame, m: BookDeskModel, live: DeskLive, ev: DeskEvents, o: BookDeskOptions): boolean {
  const still = f.reduced || f.eink;
  const s = Math.min(f.w / 3.9, f.h / 4.3);
  const K = clayFor(ctx, f.w / 2, f.h / 2 + 0.95 * s, s, f);
  live.hits = [];
  let moving = false;
  floatingWindow(K, f, o.fetching);
  slab(K, f);
  moving = drawCase(K, f, m, live, ev, still) || moving;
  const today = m.todayMinutes;
  const candle = drawCandle(K, f, today);
  moving = drawPile(K, f, m.want, ev, still) || moving;
  moving = drawBook(K, f, m, live, ev, still) || moving;
  const lamp = deskLamp(K, f, 0.95, 0.42, aimOf(live, f.w, still), isLate(f) !== live.lampFlip, live.hits);
  dusk(ctx, f);
  lamp();
  candle();
  return moving;
}

function drawCase(K: Clay, f: LhFrame, m: BookDeskModel, live: DeskLive, ev: DeskEvents, still: boolean): boolean {
  const G = K.pal.g;
  const c = K.c;
  const wood = woodOf(K.pal, f.eink);
  const woodL = mix(wood, G[1], 0.35);
  const back = mix(wood, G[7], 0.3);
  const g = caseGeometry(m.slots);
  const { y0, d, z0, bt, t } = CASE;
  const floor0 = g.floors[0] ?? z0 + bt;
  const full = g.top + bt - z0;
  // Back to front: the back, the left panel, the bottom board, then each shelf's books and the board above it, and the near panel last.
  K.shadow((CASE.x0 + CASE.x1) / 2, y0 + 0.15, z0, 0.75, 0.14);
  K.poly([[CASE.x0, y0 + 0.003, floor0], [CASE.x1, y0 + 0.003, floor0], [CASE.x1, y0 + 0.003, g.top], [CASE.x0, y0 + 0.003, g.top]], back);
  K.box(CASE.x0, y0, z0, t, d, full, wood);
  K.box(g.ix0, y0, z0, g.ix1 - g.ix0, d, bt, woodL);

  // Which spine is under the pointer: the nearest filled slot within reach.
  let near = -1;
  let best = K.s * 0.4;
  if (live.pointer) {
    for (let i = 0; i < m.filled.length; i++) {
      const b = slotBox(g, i);
      const [px, py] = K.p(b.x + b.w / 2, y0 + BOOK.inset + BOOK.d, b.z + b.h / 2);
      const dd = Math.hypot(px - live.pointer.x, py - live.pointer.y);
      if (dd < best) {
        best = dd;
        near = i;
      }
    }
  }
  const tips = live.tips;
  for (const k of Object.keys(tips)) {
    const i = Number(k);
    tips[i] = still ? 0 : (tips[i] ?? 0) * 0.8;
    if ((tips[i] ?? 0) < 0.003) delete tips[i];
  }
  if (near >= 0) tips[near] = still ? TIP_MAX : Math.min(TIP_MAX, (tips[near] ?? 0) * 0.8 + 0.025);

  let moving = Object.keys(tips).length > 0;
  const late: (() => void)[] = [];
  const by = y0 + BOOK.inset;
  for (let row = 0; row < g.rows; row++) {
    for (let col = 0; col < g.perRow; col++) {
      const i = row * g.perRow + col;
      if (i >= m.slots) break;
      const b = slotBox(g, i);
      const hue = m.filled[i];
      if (!hue) {
        // An empty slot: a faint spine drawn flat on the back of the shelf.
        K.poly([[b.x, y0 + 0.006, b.z], [b.x + b.w, y0 + 0.006, b.z], [b.x + b.w, y0 + 0.006, b.z + b.h * 0.9], [b.x, y0 + 0.006, b.z + b.h * 0.9]], mix(back, G[0], K.pal.dark ? 0.16 : 0.42));
        continue;
      }
      const fresh = i === m.filled.length - 1 && !still ? ease((performance.now() - ev.spineAt) / 1100) : 1;
      const out = (1 - fresh) * 0.5;
      if (fresh < 1) moving = true;
      const mat = material(hueMid(hue, f), K.pal);
      if (out > BOOK.inset + 0.02) {
        // Still out in front of the case: it slides in over everything, then joins the shelf's own order.
        late.push(() => {
          c.save();
          c.globalAlpha = Math.min(1, fresh * 3);
          K.box(b.x, by + out, b.z, b.w, BOOK.d, b.h, mat, { flat: true });
          c.restore();
        });
        continue;
      }
      drawSpine(K, b, by + out, mat, tips[i] ?? 0);
    }
    // The board above this shelf spans between the side panels; it is the next shelf's floor.
    const boardZ = (g.floors[row] ?? 0) + g.gap;
    K.box(g.ix0, y0, boardZ, g.ix1 - g.ix0, d, bt, woodL);
  }
  K.box(g.ix1, y0, z0, t, d, full, wood);
  late.forEach((fn) => fn());
  return moving;
}

/** One book standing on its shelf; `tip` leans it forward off its bottom front edge. */
function drawSpine(K: Clay, b: { x: number; w: number; h: number; z: number }, y: number, mat: ReturnType<typeof material>, tip: number): void {
  const G = K.pal.g;
  const yf = y + BOOK.d;
  if (tip < 0.004) K.box(b.x, y, b.z, b.w, BOOK.d, b.h, mat, { flat: true });
  else {
    const ht = Math.sqrt(b.h * b.h - tip * tip);
    K.poly([[b.x, yf, b.z], [b.x + b.w, yf, b.z], [b.x + b.w, yf + tip, b.z + ht], [b.x, yf + tip, b.z + ht]], mat.l);
    K.poly([[b.x + b.w, y, b.z], [b.x + b.w, yf, b.z], [b.x + b.w, yf + tip, b.z + ht], [b.x + b.w, y + tip, b.z + ht]], mat.r);
    K.poly([[b.x, y + tip, b.z + ht], [b.x + b.w, y + tip, b.z + ht], [b.x + b.w, yf + tip, b.z + ht], [b.x, yf + tip, b.z + ht]], mat.t);
  }
  K.line([b.x + 0.01, yf + 0.002 + tip * 0.8, b.z + b.h * 0.8], [b.x + b.w - 0.01, yf + 0.002 + tip * 0.8, b.z + b.h * 0.8], mix(mat.l, G[0], 0.45), 1);
}

/** The candle: lit once you have read today, a little shorter for every half hour. Returns its glow to draw after the dusk tint. */
function drawCandle(K: Clay, f: LhFrame, today: number): () => void {
  const G = K.pal.g;
  const h = 0.26 - Math.min(0.16, today / 240);
  K.shadow(-0.9, -0.45, 0.14, 0.16, 0.14);
  K.cyl(-0.9, -0.45, 0.14, 0.1, 0.02, G[4]);
  K.cyl(-0.9, -0.45, 0.16, 0.05, h, G[0]);
  if (today > 0) {
    const [fx, fy] = K.p(-0.9, -0.45, 0.16 + h + 0.01);
    flame(K.c, fx, fy, K.s * 0.12, f.t, K.pal, f.eink);
  }
  return () => {
    if (today <= 0 || f.eink) return;
    const [gx, gy] = K.p(-0.9, -0.45, 0.4);
    K.c.save();
    K.c.globalCompositeOperation = 'source-atop';
    softGlow(K.c, gx, gy, 0.45 * K.s, f.w, f.h, K.pal.warm, 0.22);
    K.c.restore();
  };
}

/** Want to read: the pile, one book for each you have not started; a new one drops in. */
function drawPile(K: Clay, f: LhFrame, want: number, ev: DeskEvents, still: boolean): boolean {
  let moving = false;
  for (let i = 0; i < want; i++) {
    const k = i === want - 1 && !still ? ease((performance.now() - ev.pileAt) / 700) : 1;
    if (k < 1) moving = true;
    const hue = PILE_HUES[i % PILE_HUES.length] ?? 'gray';
    K.box(-1.12 + (hash(i) - 0.5) * 0.06, -0.05 + (hash(i * 2) - 0.5) * 0.05, 0.14 + i * 0.075 + (1 - k) * 0.5, 0.44, 0.3, 0.07, hueMid(hue, f), { flat: true });
  }
  return moving;
}

/** The open book at its place: read pages on the left and the rest on the right, the coral ribbon, and a page that turns as you read on. */
function drawBook(K: Clay, f: LhFrame, m: BookDeskModel, live: DeskLive, ev: DeskEvents, still: boolean): boolean {
  const G = K.pal.g;
  const cur = m.cur ?? { title: '', author: '', hue: 'gray' as HueName, pct: 0 };
  const [cz, bx0, bx1, by0, by1] = [0.14, -0.6, 0.25, 0.05, 0.5] as const;
  const pct = cur.pct / 100;
  const paper = f.eink ? G[0] : mix(G[0], PAGE_CREAM, 0.6);
  K.shadow((bx0 + bx1) / 2, (by0 + by1) / 2, cz, 0.55, 0.12);
  K.box(bx0, by0, cz, bx1 - bx0, by1 - by0, 0.02, hueMid(cur.hue, f), { flat: true });
  const mx = (bx0 + bx1) / 2;
  const thL = 0.012 + 0.05 * pct;
  const thR = 0.012 + 0.05 * (1 - pct);
  K.poly([[bx0 + 0.02, by0 + 0.02, cz + 0.02 + thL], [mx, by0 + 0.02, cz + 0.06 + thL], [mx, by1 - 0.02, cz + 0.06 + thL], [bx0 + 0.02, by1 - 0.02, cz + 0.02 + thL]], paper);
  K.poly([[mx, by0 + 0.02, cz + 0.06 + thR], [bx1 - 0.02, by0 + 0.02, cz + 0.02 + thR], [bx1 - 0.02, by1 - 0.02, cz + 0.02 + thR], [mx, by1 - 0.02, cz + 0.06 + thR]], mix(paper, G[3], 0.18));
  for (let i = 0; i < 5; i++) {
    const y = by0 + 0.08 + i * 0.07;
    K.line([bx0 + 0.07, y, cz + 0.05 + thL], [mx - 0.05, y, cz + 0.06 + thL], G[4], 0.6).line([mx + 0.05, y, cz + 0.06 + thR], [bx1 - 0.07, y, cz + 0.05 + thR], G[4], 0.6);
  }
  K.line([mx, by1 - 0.02, cz + 0.06], [mx + 0.03, by1 + 0.14, cz + 0.005], K.pal.coral, Math.max(1.5, K.s * 0.035));
  const turn = still ? 1 : (performance.now() - ev.turnAt) / 650;
  if (turn < 1) {
    const a = turn * Math.PI;
    const tipX = mx + Math.cos(a) * (bx1 - mx - 0.02);
    const tipZ = cz + 0.06 + Math.sin(a) * 0.3;
    K.poly([[mx, by0 + 0.02, cz + 0.06], [tipX, by0 + 0.02, tipZ], [tipX, by1 - 0.02, tipZ], [mx, by1 - 0.02, cz + 0.06]], mix(paper, PAGE_LIGHT, 0.4), G[3]);
  }
  const [hx, hy] = K.p(mx, (by0 + by1) / 2, cz + 0.08);
  live.hits.push({ kind: 'book', x: hx, y: hy, r: K.s * 0.42 });
  return turn < 1;
}
