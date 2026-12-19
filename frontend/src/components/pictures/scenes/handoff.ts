/**
 * @file handoff.ts
 * @description The handoff moment: a book passing from a phone to an e-reader, ribbon first. It plays once, 1.2 s, when the toast appears ("Continue at 42% from another device"), then rests with the book on the e-reader. Under reduced motion or e-ink it is the finished frame. There is no artifact drawing for it: this is new, in the same clay style.
 *
 * Used by: Pictures (HandoffCanvas).
 */
import { arc, easeOut } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import { clayFor } from '../draw';
import type { LhFrame } from '../frame';
import { clayHue } from '@frameer/clay/clayHue';
import { PAGE_CREAM } from './colours';

/** How long the book takes to cross. */
export const HANDOFF_MS = 1200;

/** How far across the book is (0 on the phone, 1 on the e-reader). Still frames and a missing start give the end. */
export function handoffProgress(startedAt: number | null, now: number, still: boolean): number {
  if (still || startedAt === null) return 1;
  return Math.min(1, Math.max(0, (now - startedAt) / HANDOFF_MS));
}

/** Draws one frame; `startedAt` is when the book set off (the frame's `now` clock). Returns true while it crosses. */
export function drawHandoff(ctx: CanvasRenderingContext2D, f: LhFrame, startedAt: number | null): boolean {
  const p = handoffProgress(startedAt, f.now, f.reduced || f.eink);
  const s = Math.min(f.w / 2.7, f.h / 1.75);
  const K = clayFor(ctx, f.w / 2, f.h * 0.5 + 0.32 * s, s, f);
  const G = K.pal.g;
  const c = K.c;
  const cover = f.eink ? G[4] : mix(clayHue('teal', K.pal, false).stroke, G[3], 0.4);
  K.shadow(0, 0.05, 0, 1.0, 0.1);
  // The phone, thin and upright on the left, and the e-reader, a little wider, on the right.
  K.box(-1.2, -0.12, 0, 0.14, 0.38, 0.66, G[6]);
  K.box(-1.19, -0.09, 0.07, 0.03, 0.32, 0.52, f.eink ? G[1] : G[2]);
  K.box(0.78, -0.2, 0, 0.12, 0.56, 0.74, G[4]);
  K.box(0.79, -0.15, 0.06, 0.04, 0.46, 0.62, f.eink ? G[0] : PAGE_CREAM);
  // The book travels from over the phone to over the e-reader, ribbon at its leading end.
  const from = K.p(-1.0, 0.05, 0.7);
  const to = K.p(0.2, 0.3, 0.12);
  const [bx, by] = arc(from, to, easeOut(p), 0.5 * K.s);
  const w = 0.3 * K.s;
  const h = 0.2 * K.s;
  c.save();
  c.translate(bx, by);
  c.rotate(-0.25 * Math.sin(Math.PI * easeOut(p)));
  c.fillStyle = cover;
  c.fillRect(-w / 2, -h / 2, w, h);
  c.fillStyle = f.eink ? G[0] : PAGE_CREAM;
  c.fillRect(-w / 2 + 1, h / 2 - h * 0.28, w - 2, h * 0.28);
  c.strokeStyle = K.pal.coral;
  c.lineWidth = Math.max(1.4, 0.035 * K.s);
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(w / 2 - 2, -h / 2);
  c.lineTo(w / 2 + 0.14 * K.s, -h / 2 + 0.02 * K.s);
  c.stroke();
  c.restore();
  return p < 1;
}
