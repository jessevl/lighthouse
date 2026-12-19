/**
 * @file editionScenes.ts
 * @description The pictures of the edition's pages that stand on the page, not on a hue: the open book beside the Quote page's highlight and the bundle that forms while Today binds, and the parcel on What's new's pill. Each is fitted by its own finished outline, so the box never jumps while the bundle forms, with room for its soft shadow on the side away from the sun. Both are drawn on the page's own colour (no fill), so the clay palette's greys stand against the Quote page's ink or paper.
 *
 * Used by: Pictures (BookCanvas, BundleCanvas, ParcelCanvas).
 */
import type { Clay } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import type { HueName } from '@frameer/lib/hues';
import { clayFor } from '../draw';
import { fitTo, outlineOf, type Outline } from '@frameer/clay/fit';
import type { LhFrame } from '../frame';
import { clayHue } from '@frameer/clay/clayHue';
import { BUNDLES, bundle, type BundleKind } from './bundle';
import { shadowRoom } from './empties';

/** The open book of the Quote page: two pages of lines, the highlighted line in the highlight's own colour, a coral ribbon at the reader's place. */
function openBook(K: Clay, f: LhFrame, hue: HueName): void {
  const G = K.pal.g;
  const h = clayHue(hue, K.pal, f.eink);
  const hl = f.eink ? G[3] : mix(h.stroke, h.fill, 0.4);
  const paper = K.pal.dark && !f.eink ? G[1] : G[0];
  K.shadow(0, 0, 0, 1.6, 0.16);
  K.box(-1.08, -0.78, 0, 2.16, 1.56, 0.06, G[5]);
  const rise = (u: number): number => (Math.abs(u) < 0.5 ? 0.08 + (Math.abs(u) / 0.5) * 0.12 : 0.2 - ((Math.abs(u) - 0.5) / 0.52) * 0.06) + 0.003;
  const page = (sx: number): void => {
    K.poly([[0, -0.72, 0.08], [sx * 0.5, -0.72, 0.2], [sx * 1.02, -0.72, 0.14], [sx * 1.02, 0.72, 0.14], [sx * 0.5, 0.72, 0.2], [0, 0.72, 0.08]], sx < 0 ? mix(paper, G[2], 0.25) : paper);
    for (let i = 0; i < 9; i++) {
      const y = -0.58 + i * 0.13;
      const x0 = sx * 0.12;
      const x1 = sx * 0.9;
      if (sx > 0 && i === 4) K.line([x0, y, rise(x0)], [x1 * 0.85, y, rise(x1 * 0.85)], hl, 6);
      const end = x1 - (i === 8 ? sx * 0.3 : 0);
      K.line([x0, y, rise(x0)], [end, y, rise(x1)], G[3], 1);
    }
  };
  page(-1);
  page(1);
  K.line([0.02, 0.4, 0.09], [0.04, 0.72, 0.08], K.pal.coral, 3).line([0.04, 0.72, 0.08], [0.08, 0.95, -0.02], K.pal.coral, 3);
}

/** The parcel of What's new: a box on a step, tied with a coral string and a bow (the one coral of the picture), a small label on the front. */
function parcel(K: Clay): void {
  const G = K.pal.g;
  K.shadow(0, 0, 0, 1.0, 0.18);
  K.box(-0.7, -0.5, 0, 1.4, 1.0, 0.16, G[4]);
  K.box(-0.5, -0.38, 0.16, 1.0, 0.76, 0.62, G[2]);
  const coral = K.pal.coral;
  K.line([0, -0.38, 0.78], [0, 0.38, 0.78], coral, 1.6).line([-0.5, 0, 0.78], [0.5, 0, 0.78], coral, 1.6).line([0, 0.38, 0.78], [0, 0.38, 0.16], coral, 1.6).line([0.5, 0, 0.78], [0.5, 0, 0.16], coral, 1.6);
  const [bx, by] = K.p(0, 0, 0.8);
  const r = 0.11 * K.s;
  K.c.fillStyle = coral;
  K.c.beginPath();
  K.c.ellipse(bx - r, by - r * 0.3, r, r * 0.55, -0.4, 0, Math.PI * 2);
  K.c.ellipse(bx + r, by - r * 0.3, r, r * 0.55, 0.4, 0, Math.PI * 2);
  K.c.fill();
  K.box(0.12, -0.38, 0.5, 0.3, 0.02, 0.2, G[0]);
}

/** Space left around the picture, as a share of each side. */
const PAD = 0.04;
/** Both objects stand on a wide shadow (radius 1.5 and 1.6, wider than the empty states' objects), so the room for it grows by this much (in units of the scale). */
const SHADOW_EXTRA = 0.5;

const outlines = new Map<string, Outline>();

function fitted(key: string, f: LhFrame, still: (K: Clay) => void): { ox: number; oy: number; s: number } {
  let o = outlines.get(key);
  if (!o) {
    o = outlineOf(still, f.pal);
    outlines.set(key, o);
  }
  const room = shadowRoom(f);
  return fitTo({ x0: o.x0 - room.left - SHADOW_EXTRA, x1: o.x1 + room.right + SHADOW_EXTRA, y0: o.y0 - room.above, y1: o.y1 + room.below + SHADOW_EXTRA }, f.w, f.h, PAD);
}

/** Draws the open book with the highlight in `hue`, filling the frame's box. */
export function drawBook(ctx: CanvasRenderingContext2D, f: LhFrame, hue: HueName): void {
  const { ox, oy, s } = fitted('book', f, (K) => openBook(K, f, 'gray'));
  openBook(clayFor(ctx, ox, oy, s, f), f, hue);
}

/** Draws the bundle of an edition kind as far as the clock has got, filling the frame's box. */
export function drawBundle(ctx: CanvasRenderingContext2D, f: LhFrame, kind: BundleKind): void {
  const { sheets, bands } = BUNDLES[kind];
  const { ox, oy, s } = fitted(`bundle:${kind}`, f, (K) => bundle(K, f, sheets, bands, true));
  bundle(clayFor(ctx, ox, oy, s, f), f, sheets, bands);
}

/** The parcel of What's new's pill, filling its small box. One still frame. */
export function drawParcel(ctx: CanvasRenderingContext2D, f: LhFrame): void {
  const { ox, oy, s } = fitted('parcel', f, parcel);
  parcel(clayFor(ctx, ox, oy, s, f));
}
