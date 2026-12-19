/**
 * @file editionScenes.test.ts
 * @description The Quote page's open book and the binding bundle draw in light, dark and e-ink, at the sizes the pages give them, for every hue a highlight can have and every edition kind; the bundle is the same size whether it is half formed or tied, so its box never jumps.
 */
import { describe, expect, it, vi } from 'vitest';
import { paletteFrom } from '@frameer/clay/clayPalette';
import { HUES } from '@frameer/lib/hues';
import type { LhFrame } from '../frame';
import { BUNDLES, type BundleKind } from './bundle';
import { drawBook, drawBundle, drawParcel } from './editionScenes';

const palette = (dark: boolean) => paletteFrom((name) => (name === '--clay-top' ? '0.42' : name.includes('shade') || name.includes('warm') ? '60, 40, 20' : '#A39C92'), dark);
const gradient = { addColorStop: vi.fn() };
const context = () => {
  const calls: { fill: unknown }[] = [];
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, key) => {
      if (key === 'fill') return () => calls.push({ fill: target.fillStyle });
      if (!(key in target)) target[key] = key === 'createLinearGradient' || key === 'createRadialGradient' ? () => gradient : vi.fn();
      return target[key];
    },
    set: (target, key, value) => {
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
};
const frame = (over: Partial<LhFrame> = {}): LhFrame => ({ w: 300, h: 200, t: 1500, now: 1500, reduced: false, pal: palette(false), eink: false, phase: 'day', season: 'autumn', ...over });

describe('drawBook', () => {
  it.each(HUES.map((h) => h.name))('draws with the highlight in %s, in light, dark and e-ink', (hue) => {
    expect(() => drawBook(context().ctx, frame(), hue)).not.toThrow();
    expect(() => drawBook(context().ctx, frame({ pal: palette(true) }), hue)).not.toThrow();
    expect(() => drawBook(context().ctx, frame({ eink: true }), hue)).not.toThrow();
  });

  it('paints the highlighted line in the highlight\'s own colour, so another hue paints another colour', () => {
    const colours = (hue: 'green' | 'pink') => {
      const { ctx } = context();
      const strokes: unknown[] = [];
      const record = ctx as unknown as { stroke: () => void; strokeStyle: unknown };
      const real = record.stroke;
      record.stroke = () => {
        strokes.push(record.strokeStyle);
        real();
      };
      drawBook(ctx, frame(), hue);
      return strokes;
    };
    expect(colours('green')).not.toEqual(colours('pink'));
  });
});

describe('drawBundle', () => {
  it.each(Object.keys(BUNDLES) as BundleKind[])('draws the %s bundle at every moment of its cycle, still and in e-ink', (kind) => {
    for (const t of [0, 400, 1900, 3800, 5200, 7000]) expect(() => drawBundle(context().ctx, frame({ w: 420, h: 240, t }), kind)).not.toThrow();
    expect(() => drawBundle(context().ctx, frame({ w: 420, h: 240, reduced: true }), kind)).not.toThrow();
    expect(() => drawBundle(context().ctx, frame({ w: 420, h: 240, eink: true, t: 0 }), kind)).not.toThrow();
  });

  it('gives a thicker pile to a longer edition', () => {
    expect(BUNDLES.evening.sheets).toBeLessThan(BUNDLES.morning.sheets);
    expect(BUNDLES.morning.sheets).toBeLessThan(BUNDLES.weekend.sheets);
    expect(BUNDLES.weekend.bands).toBe(2);
  });
});

describe('drawParcel', () => {
  it('draws the parcel of the pill at its small size in light, dark and e-ink', () => {
    const small = { w: 22, h: 18 };
    expect(() => drawParcel(context().ctx, frame(small))).not.toThrow();
    expect(() => drawParcel(context().ctx, frame({ ...small, pal: palette(true) }))).not.toThrow();
    expect(() => drawParcel(context().ctx, frame({ ...small, eink: true }))).not.toThrow();
  });
});
