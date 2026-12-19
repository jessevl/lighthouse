/**
 * @file empties.test.ts
 * @description Every empty-state object draws, in light, dark and e-ink, still and moving; each is fitted inside its box; e-ink draws no letters and no glow; and the kit's hue helper gives grey under e-ink.
 */
import { describe, expect, it, vi } from 'vitest';
import { paletteFrom } from '@frameer/clay/clayPalette';
import { Clay } from '@frameer/clay/clay';
import { EMPTY_SCENES, PLACE_OBJECTS, type EmptyObject } from '@/lib/pictures/emptyScenes';
import type { LhFrame } from '../frame';
import { clayFor } from '../draw';
import { clayHue } from '@frameer/clay/clayHue';
import { extrude, rect } from '@frameer/clay/shapes';
import { fitTo, outlineOf } from '@frameer/clay/fit';
import { OBJECTS, drawEmpty, movesWhileAwake } from './empties';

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

const frame = (over: Partial<LhFrame> = {}): LhFrame => ({ w: 168, h: 120, t: 1500, now: 1500, reduced: false, pal: palette(false), eink: false, phase: 'day', season: 'autumn', ...over });

const ALL: EmptyObject[] = [...EMPTY_SCENES, ...PLACE_OBJECTS];

describe('drawEmpty', () => {
  it('has a drawing for every scene name', () => {
    for (const scene of ALL) expect(OBJECTS[scene], scene).toBeTypeOf('function');
  });

  it.each(ALL)('draws %s in light, dark, e-ink and still', (scene) => {
    expect(() => drawEmpty(context(), frame(), scene)).not.toThrow();
    expect(() => drawEmpty(context(), frame({ pal: palette(true) }), scene)).not.toThrow();
    expect(() => drawEmpty(context(), frame({ eink: true, t: 0, reduced: true }), scene)).not.toThrow();
    expect(() => drawEmpty(context(), frame({ w: 88, h: 64 }), scene)).not.toThrow();
  });

  it.each(ALL)('fits %s inside the box with room around it', (scene) => {
    const pal = palette(false);
    const still = frame({ t: 0, reduced: true, eink: true });
    const outline = outlineOf((K) => OBJECTS[scene](K, still), pal);
    const { ox, oy, s } = fitTo(outline, 168, 120, 0.05);
    expect(s).toBeGreaterThan(5);
    expect(ox + outline.x0 * s).toBeGreaterThanOrEqual(0);
    expect(ox + outline.x1 * s).toBeLessThanOrEqual(168);
    expect(oy + outline.y0 * s).toBeGreaterThanOrEqual(0);
    expect(oy + outline.y1 * s).toBeLessThanOrEqual(120);
  });

  it('moves only the radio, the letterbox, the reel and the keycaps while awake', () => {
    expect(ALL.filter(movesWhileAwake)).toEqual(['radio', 'reel', 'letterbox', 'keycaps']);
  });
});

describe('clayFor', () => {
  it('draws shadows in light and dark, and none on e-ink', () => {
    const lit = context();
    const flat = context();
    clayFor(lit, 50, 50, 20, frame()).shadow(0, 0, 0, 1);
    clayFor(flat, 50, 50, 20, frame({ eink: true })).shadow(0, 0, 0, 1);
    expect(lit.fill).toHaveBeenCalled();
    expect(flat.fill).not.toHaveBeenCalled();
  });
});

describe('the kit', () => {
  it('gives a hue its fill and stroke by theme, and greys under e-ink', () => {
    const light = clayHue('blue', palette(false), false);
    const dark = clayHue('blue', palette(true), false);
    expect(light.fill).not.toBe(dark.fill);
    expect(light.stroke).toBe('#3F7FD1');
    expect(dark.stroke).toBe('#78A9EE');
    const eink = clayHue('blue', palette(false), true);
    expect(eink.fill).toBe(palette(false).g[0]);
    expect(eink.stroke).toBe(palette(false).g[6]);
  });

  it('turns a rectangle about its centre', () => {
    const [a, b] = rect(1, 1, 2, 1, Math.PI / 2);
    expect(a?.[0]).toBeCloseTo(2);
    expect(a?.[1]).toBeCloseTo(-1);
    expect(b?.[0]).toBeCloseTo(2);
    expect(b?.[1]).toBeCloseTo(3);
  });

  it('extrudes only the faces that look toward the viewer', () => {
    const poly = vi.fn();
    const K = new Clay(context(), 0, 0, 10, palette(false));
    K.poly = poly;
    extrude(K, rect(0, 0, 1, 1), 0, 1, '#A39C92');
    // Two visible sides and the top of a box.
    expect(poly).toHaveBeenCalledTimes(3);
  });
});

describe('the lamp (settings, Reading)', () => {
  const glows = (over: Partial<LhFrame>) => {
    const ctx = context();
    drawEmpty(ctx, frame(over), 'lamp');
    return (ctx.fillRect as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
  };

  it('is lit in the evening and at night, and not by day', () => {
    expect(glows({ phase: 'evening' })).toBeGreaterThan(glows({ phase: 'day' }));
    expect(glows({ phase: 'night' })).toBe(glows({ phase: 'evening' }));
    expect(glows({ phase: 'morning' })).toBe(glows({ phase: 'day' }));
  });

  it('gives no light on e-ink', () => {
    expect(glows({ phase: 'night', eink: true, t: 0, reduced: true })).toBe(glows({ phase: 'day', eink: true, t: 0, reduced: true }));
  });
});

describe('the unlit and the lit lighthouse (error screen)', () => {
  it('lightlit adds the lamp glow that lightout lacks', () => {
    const count = (scene: 'lightout' | 'lightlit') => {
      const ctx = context();
      drawEmpty(ctx, frame(), scene);
      return (ctx.fillRect as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
    };
    expect(count('lightlit')).toBeGreaterThan(count('lightout'));
  });
});
