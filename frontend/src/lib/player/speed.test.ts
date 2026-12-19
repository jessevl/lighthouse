import { describe, expect, it } from 'vitest';
import { clampSpeed, presetOf, SPEED_PRESETS, stepSpeed } from './speed';

describe('the speed menu rules', () => {
  it('offers 0.8 to 3×', () => {
    expect(SPEED_PRESETS[0]).toBe(0.8);
    expect(SPEED_PRESETS[SPEED_PRESETS.length - 1]).toBe(3);
  });
  it('steps by 0.05 without float dust and stays in range', () => {
    expect(stepSpeed(1.2, 1)).toBe(1.25);
    expect(stepSpeed(1.1, 1)).toBe(1.15);
    expect(stepSpeed(0.5, -1)).toBe(0.5);
    expect(stepSpeed(3, 1)).toBe(3);
    expect(clampSpeed(1.2000000000000002)).toBe(1.2);
    expect(clampSpeed(NaN)).toBe(1);
  });
  it('ticks a preset only when it matches', () => {
    expect(presetOf(1.5)).toBe(1.5);
    expect(presetOf(1.35)).toBeNull();
  });
});
