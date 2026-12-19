/**
 * @file progress.test.ts
 * @description The watched rule: unwatched under 2 %, started with time left, watched from 95 % or when played by hand.
 */
import { describe, expect, it } from 'vitest';
import { watchProgress } from './progress';

const prog = (fraction: number) => ({ seconds: null, fraction, duration: null, updated_at: 0 });

describe('watchProgress', () => {
  it('leaves a stray open unmarked', () => {
    expect(watchProgress({ progress: prog(0.01), duration: 600 }).state).toBe('unwatched');
    expect(watchProgress({ duration: 600 }).state).toBe('unwatched');
  });
  it('gives the time left of a started video', () => {
    const p = watchProgress({ progress: prog(0.5), duration: 600 });
    expect(p.state).toBe('started');
    expect(Math.round(p.leftSeconds)).toBe(300);
  });
  it('calls 95 % and a played video watched', () => {
    expect(watchProgress({ progress: prog(0.96), duration: 600 }).state).toBe('watched');
    expect(watchProgress({ media_state: 'played', duration: 600 }).state).toBe('watched');
  });
});
