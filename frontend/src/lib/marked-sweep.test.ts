import { describe, expect, it } from 'vitest';
import { SWEEP_MAX_ROWS, SWEEP_ROW_MS, SWEEP_STEP_MS, restoreRows, sweepDelay, sweepDuration, sweepRows, sweeps } from './marked-sweep';

const rows = (...ids: string[]) => ids.map((id) => ({ id }));

describe('marked-sweep', () => {
  it('only the Unread view sweeps; All keeps its rows', () => {
    expect(sweeps('unread')).toBe(true);
    expect(sweeps('all')).toBe(false);
    expect(sweeps('read')).toBe(false);
  });

  it('staggers rows 30 ms apart from the top', () => {
    expect(sweepDelay(0)).toBe(0);
    expect(sweepDelay(3)).toBe(3 * SWEEP_STEP_MS);
  });

  it('waits for the last drawn row, and not for a thousand', () => {
    expect(sweepDuration(2)).toBe(2 * SWEEP_STEP_MS + SWEEP_ROW_MS);
    expect(sweepDuration(1000)).toBe(SWEEP_MAX_ROWS * SWEEP_STEP_MS + SWEEP_ROW_MS);
  });

  it('splits what stays from what was swept, and an empty remainder is the caught-up state', () => {
    const { kept, swept } = sweepRows(rows('1', '2', '3'), ['1', '2', '3']);
    expect(kept).toEqual([]);
    expect(swept.map((e) => e.id)).toEqual(['1', '2', '3']);
    expect(sweepRows(rows('1', '2', '3'), ['2']).kept.map((e) => e.id)).toEqual(['1', '3']);
  });

  it('undo puts the rows back in their old places', () => {
    const before = rows('1', '2', '3', '4');
    const { kept, swept } = sweepRows(before, ['2', '3']);
    expect(restoreRows(kept, swept, before)?.map((e) => e.id)).toEqual(['1', '2', '3', '4']);
    expect(restoreRows([], swept, before)?.map((e) => e.id)).toEqual(['2', '3']);
  });

  it('undo does nothing when a fetch changed the list', () => {
    const before = rows('1', '2');
    expect(restoreRows(rows('9'), rows('1', '2'), before)).toBeNull();
  });
});
