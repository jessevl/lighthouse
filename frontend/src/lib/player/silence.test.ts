import { describe, expect, it } from 'vitest';
import { MAX_RATE, MIN_QUIET_MS, QUIET_LEVEL, rmsOf, savedText, stepTrim, TRIM_START } from './silence';

describe('trim silence maths', () => {
  it('measures the level of samples', () => {
    expect(rmsOf([])).toBe(0);
    expect(rmsOf([0, 0, 0])).toBe(0);
    expect(rmsOf([1, -1, 1, -1])).toBe(1);
    expect(rmsOf([0.5, -0.5])).toBeCloseTo(0.5, 5);
  });

  it('leaves a short breath alone and hurries a long quiet stretch', () => {
    let s = TRIM_START;
    let r = stepTrim(s, 0.001, 100, 1.5);
    expect(r.rate).toBe(1.5);
    expect(r.saved).toBe(0);
    s = r.state;
    r = stepTrim(s, 0.001, MIN_QUIET_MS, 1.5);
    expect(r.state.fast).toBe(true);
    expect(r.rate).toBeCloseTo(3.75, 5);
    expect(r.saved).toBeGreaterThan(0);
  });

  it('returns to the chosen speed the moment the voice is back', () => {
    const fast = stepTrim({ quietMs: 900, fast: true }, 0.001, 60, 1);
    expect(fast.rate).toBe(2.5);
    const back = stepTrim(fast.state, QUIET_LEVEL + 0.01, 60, 1);
    expect(back.rate).toBe(1);
    expect(back.state).toEqual(TRIM_START);
    expect(back.saved).toBe(0);
  });

  it('never goes past the speed the browser mutes at', () => {
    expect(stepTrim({ quietMs: 900, fast: true }, 0, 60, 3).rate).toBe(MAX_RATE);
  });

  it('counts saved seconds at the chosen speed', () => {
    // 1 s of quiet at 1x played at 2.5x: the quiet took 0.4 s of real time, 0.6 s was saved.
    const r = stepTrim({ quietMs: 900, fast: true }, 0, 400, 1);
    expect(r.saved).toBeCloseTo(0.4 * 1.5, 5);
  });

  it('says the saving in words', () => {
    expect(savedText(40)).toBe('40 s');
    expect(savedText(12 * 60 + 10)).toBe('12 min');
    expect(savedText(3 * 3600 + 10 * 60)).toBe('3 h 10 min');
    expect(savedText(7200)).toBe('2 h');
  });
});
