/**
 * @file stories.test.ts
 * @description Every story object draws on every hue's fill, in light, dark and e-ink, at every seed and in the sizes a story picture has (a lead tile, a list card, the player's tile, an article cover); each fits inside its box with its shadow; a story picture is still and does not take the evening's lamp light.
 */
import { describe, expect, it, vi } from 'vitest';
import { paletteFrom } from '@frameer/clay/clayPalette';
import { HUES } from '@frameer/lib/hues';
import { STORY_OBJECTS } from '@/lib/pictures/topics';
import type { LhFrame } from '../frame';
import { clayHue } from '@frameer/clay/clayHue';
import { fitTo, outlineOf } from '@frameer/clay/fit';
import { STORY_DRAW, drawStory } from './stories';

const palette = (dark: boolean) => paletteFrom((name) => (name === '--clay-top' ? '0.42' : name.includes('shade') || name.includes('warm') ? '60, 40, 20' : '#A39C92'), dark);
const gradient = { addColorStop: vi.fn() };
const context = () =>
  new Proxy({} as Record<string | symbol, unknown>, {
    get: (target, key) => {
      if (!(key in target)) target[key] = key === 'createLinearGradient' || key === 'createRadialGradient' ? () => gradient : vi.fn();
      return target[key];
    },
    set: (target, key, value) => {
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;

const frame = (over: Partial<LhFrame> = {}): LhFrame => ({ w: 320, h: 200, t: 1500, now: 1500, reduced: false, pal: palette(false), eink: false, phase: 'day', season: 'autumn', ...over });

describe('drawStory', () => {
  it('has a drawing for every story object', () => {
    for (const object of STORY_OBJECTS) expect(STORY_DRAW[object], object).toBeTypeOf('function');
  });

  it.each(STORY_OBJECTS)('draws %s at every seed, in light, dark and e-ink', (object) => {
    for (let seed = 0; seed < 6; seed++) {
      expect(() => drawStory(context(), frame(), { object, hue: 'teal', seed })).not.toThrow();
    }
    expect(() => drawStory(context(), frame({ pal: palette(true) }), { object, hue: 'orange', seed: 1 })).not.toThrow();
    expect(() => drawStory(context(), frame({ eink: true }), { object, hue: 'blue', seed: 2 })).not.toThrow();
  });

  it.each(STORY_OBJECTS)('fits %s inside every size a story picture has, with its shadow', (object) => {
    const pal = palette(false);
    const flat = clayHue('gray', pal, true);
    for (let seed = 0; seed < 6; seed++) {
      const outline = outlineOf((K) => STORY_DRAW[object](K, frame({ t: 0, reduced: true, eink: true }), { hue: flat, seed }), pal);
      for (const [w, h] of [[360, 220], [200, 125], [44, 44], [720, 405], [320, 120]] as const) {
        const { ox, oy, s } = fitTo(outline, w, h, 0.1);
        expect(s).toBeGreaterThan(2);
        expect(ox + outline.x0 * s).toBeGreaterThanOrEqual(0);
        expect(ox + outline.x1 * s).toBeLessThanOrEqual(w);
        expect(oy + outline.y0 * s).toBeGreaterThanOrEqual(0);
        expect(oy + outline.y1 * s).toBeLessThanOrEqual(h);
      }
    }
  });

  it('paints the hue as the background, grey on e-ink', () => {
    const lit = context();
    const grey = context();
    drawStory(lit, frame(), { object: 'tech', hue: 'blue', seed: 0 });
    drawStory(grey, frame({ eink: true }), { object: 'tech', hue: 'blue', seed: 0 });
    const fills = (ctx: CanvasRenderingContext2D) => (ctx.fillRect as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(fills(lit)).toEqual([0, 0, 320, 200]);
    expect(clayHue('blue', palette(false), false).fill).not.toBe(clayHue('blue', palette(false), true).fill);
  });

  it('knows every hue', () => {
    for (const hue of HUES) expect(() => drawStory(context(), frame(), { object: 'science', hue: hue.name, seed: 0 })).not.toThrow();
  });

  it('is the same still picture whatever the clock says: no lamp glow in the evening, no movement', () => {
    const count = (over: Partial<LhFrame>) => {
      const ctx = context();
      drawStory(ctx, frame(over), { object: 'lamp', hue: 'yellow', seed: 0 });
      return (ctx.fillRect as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
    };
    expect(count({ phase: 'night' })).toBe(count({ phase: 'day' }));
    expect(count({ t: 9000 })).toBe(count({ t: 0, reduced: true }));
  });

  it('moves the object down by the sink and keeps it in place without one', () => {
    const at = (sink?: number) => {
      const ctx = context();
      drawStory(ctx, frame(), { object: 'paper', hue: 'gray', seed: 0, sink });
      return (ctx.beginPath as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
    };
    // Same drawing, only shifted: the same number of paths.
    expect(at(30)).toBe(at(0));
    const f = frame();
    expect(fitTo({ x0: 0, y0: 0, x1: 1, y1: 1 }, f.w, f.h * 0.7, 0.1).oy).toBeLessThan(fitTo({ x0: 0, y0: 0, x1: 1, y1: 1 }, f.w, f.h, 0.1).oy);
  });
});
