/**
 * @file weekStacks.ts
 * @description The reading week as seven small stacks of paper in a diagonal row, oldest first: a sheet for every six minutes read, today's top sheet in coral (the one coral of the picture: it marks the current day), an empty day as a dashed outline, and the weekday's letter under each stack in the page's ink (`--ink-2`, today's in `--coral-ink`). Fitted to its box by the tallest stack, so the box never jumps. Still: it does not move.
 *
 * Used by: Pictures (WeekCanvas).
 */
import { hash } from '@frameer/clay/clay';
import type { DayStack } from '@/lib/pictures/weekStacks';
import { clayFor } from '../draw';
import type { LhFrame } from '../frame';

/** The width of the row in units of the scale (the first stack's left corner to the last stack's right one), and the height of one sheet. */
const ROW_W = 8.2;
const SHEET = 0.11;
/** Pixels under the stacks for the day letters. */
const LABEL_ROOM = 22;

export function drawWeekStacks(ctx: CanvasRenderingContext2D, f: LhFrame, days: readonly DayStack[]): void {
  const { pal } = f;
  const G = pal.g;
  // Stacks up to five sheets high leave the scale alone, so a quiet week is not drawn larger than a busy one.
  const tallest = Math.max(5, ...days.map((d) => d.sheets)) * SHEET;
  const s = Math.max(1, Math.min(f.w / ROW_W, (f.h - LABEL_ROOM - 4) / (tallest + 0.65)));
  // The row runs from -0.52 s to 7.38 s across the box; its feet sit 0.6 s below the origin.
  const K = clayFor(ctx, f.w / 2 - 3.43 * s, f.h - LABEL_ROOM - 0.62 * s, s, f);
  const style = getComputedStyle(ctx.canvas);
  const ink = style.getPropertyValue('--ink-2').trim() || G[6];
  const todayInk = style.getPropertyValue('--coral-ink').trim() || pal.coralDeep;
  days.forEach((d, i) => {
    const x = i * 0.66;
    const y = -i * 0.66;
    K.shadow(x + 0.3, y + 0.3, 0, 0.5, 0.12);
    if (d.sheets === 0) {
      ctx.save();
      ctx.setLineDash([2, 3]);
      K.path([[x, y, 0], [x + 0.6, y, 0], [x + 0.6, y + 0.6, 0], [x, y + 0.6, 0]]);
      ctx.strokeStyle = G[4];
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
    for (let k = 0; k < d.sheets; k++) {
      const top = k === d.sheets - 1;
      const colour = d.today && top && !f.eink ? pal.coral : k % 2 ? G[1] : G[2];
      K.box(x + (hash(i * 9 + k) - 0.5) * 0.06, y + (hash(i * 7 + k) - 0.5) * 0.06, k * SHEET, 0.6, 0.6, SHEET, colour, { flat: true });
    }
    const [lx, ly] = K.p(x + 0.6, y + 0.6, 0);
    ctx.fillStyle = d.today && !f.eink ? todayInk : ink;
    ctx.font = '500 11px Geist, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(d.letter, lx, ly + 16);
  });
}
