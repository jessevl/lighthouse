/**
 * @file twoInks.test.ts
 * @description The two-ink rule: only black, #9a9a9a and white come out, lines sit where tones meet, the paper stays transparent.
 */
import { describe, expect, it } from 'vitest';
import { INK_GREY, twoInks } from './twoInks';

function image(w: number, h: number, px: (x: number, y: number) => [number, number, number, number]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(px(x, y), (y * w + x) * 4);
  return d;
}
const colours = (d: Uint8ClampedArray) => {
  const seen = new Set<string>();
  for (let i = 0; i < d.length; i += 4) seen.add(d[i + 3] === 0 ? 'clear' : `${d[i]},${d[i + 1]},${d[i + 2]}`);
  return seen;
};

describe('twoInks', () => {
  it('leaves only black, the grey ink, white and clear, whatever the scene used', () => {
    const d = image(24, 24, (x, y) => [(x * 11) % 256, (y * 9) % 256, (x * y) % 256, x === 0 ? 0 : 255]);
    twoInks(d, 24, 24, 2);
    for (const c of colours(d)) expect(['clear', '0,0,0', `${INK_GREY},${INK_GREY},${INK_GREY}`, '255,255,255']).toContain(c);
  });

  it('draws a black line where a light face meets a mid one, and none inside a flat face', () => {
    const d = image(8, 4, (x) => (x < 4 ? [240, 240, 240, 255] : [170, 170, 170, 255]));
    twoInks(d, 8, 4);
    const at = (x: number) => d[(1 * 8 + x) * 4];
    expect(at(3)).toBe(0); // the white side of the meeting
    expect(at(4)).toBe(INK_GREY);
    expect(at(0)).toBe(255);
    expect(at(7)).toBe(INK_GREY);
  });

  it('inks the edge of an object against the paper and keeps the paper transparent', () => {
    const d = image(6, 3, (x) => (x < 2 ? [0, 0, 0, 0] : [250, 250, 250, 255]));
    twoInks(d, 6, 3);
    expect(d[(1 * 6 + 0) * 4 + 3]).toBe(0);
    expect(d[(1 * 6 + 2) * 4]).toBe(0);
    expect(d[(1 * 6 + 4) * 4]).toBe(255);
  });

  it('judges a half-transparent pixel as it looks on white paper', () => {
    const d = image(3, 1, () => [0, 0, 0, 100]);
    twoInks(d, 3, 1);
    expect(colours(d)).toEqual(new Set(['clear']));
  });
});
