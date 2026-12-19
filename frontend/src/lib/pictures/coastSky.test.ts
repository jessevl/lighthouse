/**
 * @file coastSky.test.ts
 * @description The coast's sky: a gull early, then every 24 to 36 s; clouds that drift and stand still at t 0; a beam that eases toward the pointer and back.
 */
import { describe, expect, it } from 'vitest';
import { BEAM_EASE_MS, GULL_CROSS_MS, GULL_FIRST_MS, beamSettled, cloudX, easeBeam, gullProgress, pointerAim, sweepAim } from './coastSky';

describe('gullProgress', () => {
  it('has no gull at t 0 (a still frame) or just before the first', () => {
    expect(gullProgress(0)).toBeNull();
    expect(gullProgress(GULL_FIRST_MS - 1)).toBeNull();
  });

  it('crosses once early, within the 14 s rest window', () => {
    expect(gullProgress(GULL_FIRST_MS)).toBe(0);
    expect(gullProgress(GULL_FIRST_MS + GULL_CROSS_MS / 2)).toBeCloseTo(0.5);
    expect(GULL_FIRST_MS + GULL_CROSS_MS).toBeLessThan(14000);
    expect(gullProgress(GULL_FIRST_MS + GULL_CROSS_MS + 1)).toBeNull();
  });

  it('comes again after a gap of 24 to 36 s', () => {
    const starts: number[] = [];
    let was = false;
    for (let t = 0; t < 250000; t += 100) {
      const now = gullProgress(t) !== null;
      if (now && !was) starts.push(t);
      was = now;
    }
    expect(starts.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < starts.length; i++) {
      const gap = (starts[i] ?? 0) - (starts[i - 1] ?? 0) - GULL_CROSS_MS;
      expect(gap).toBeGreaterThanOrEqual(23900);
      expect(gap).toBeLessThanOrEqual(36200);
    }
  });
});

describe('cloudX', () => {
  it('stands at its place at t 0 and drifts to the right', () => {
    expect(cloudX(0, 0)).toBeCloseTo(0.16);
    expect(cloudX(0, 10000)).toBeGreaterThan(cloudX(0, 0));
  });

  it('stays within a little past the picture', () => {
    for (let t = 0; t < 400000; t += 5000) for (const i of [0, 1, 2]) expect(cloudX(i, t)).toBeGreaterThanOrEqual(-0.2);
  });
});

describe('the beam', () => {
  const lamp = { x: 100, y: 100 };

  it('aims at the pointer, reaching out at least a little', () => {
    const a = pointerAim({ x: 300, y: 100 }, lamp, 520, 320, 44);
    expect(a.x).toBeCloseTo(200);
    expect(a.y).toBeCloseTo(0);
    expect(a.lit).toBe(1);
    const near = pointerAim({ x: 110, y: 100 }, lamp, 520, 320, 44);
    expect(Math.hypot(near.x, near.y)).toBeCloseTo(44 * 1.4);
  });

  it('does not turn steeply up or down, and reaches no further than 60 % of the width', () => {
    const up = pointerAim({ x: 120, y: -400 }, lamp, 520, 320, 44);
    expect(up.y).toBeLessThan(0);
    const far = pointerAim({ x: 5000, y: 100 }, lamp, 520, 320, 44);
    expect(far.x).toBeCloseTo(520 * 0.6);
  });

  it('eases toward its target and settles', () => {
    const target = { x: 200, y: 0, lit: 1 };
    let beam = { x: 0, y: 0, lit: 0 };
    beam = easeBeam(beam, target, BEAM_EASE_MS);
    expect(beam.x).toBeGreaterThan(50);
    expect(beam.x).toBeLessThan(200);
    expect(beamSettled(beam, target, 44)).toBe(false);
    for (let i = 0; i < 60; i++) beam = easeBeam(beam, target, 33);
    expect(beamSettled(beam, target, 44)).toBe(true);
  });

  it('eases back to dark by day', () => {
    let beam = { x: 200, y: 0, lit: 1 };
    const back = sweepAim(0, 44, false);
    expect(back.lit).toBe(0);
    for (let i = 0; i < 80; i++) beam = easeBeam(beam, back, 33);
    expect(beam.lit).toBeLessThan(0.02);
  });

  it('sweeps from side to side when lit', () => {
    expect(sweepAim(0, 44, true).x).toBeGreaterThan(0);
    expect(sweepAim(2600, 44, true).x).toBeLessThan(0);
    expect(sweepAim(0, 44, true).lit).toBe(1);
  });
});
