/**
 * @file readerResume.test.ts
 * @description Where the EPUB reader opens a book and when it may save: a percentage without a CFI resumes by
 * percentage, and nothing is saved before the saved position is restored (known issue: progress reset to 0).
 */
import { describe, expect, it } from 'vitest';
import { canSaveProgress, chooseInitialProgress, hasPosition, openingLabel, planResume, waitsForLocations } from './readerResume';

describe('chooseInitialProgress', () => {
  it('takes a percentage-only position when the other side has nothing', () => {
    expect(chooseInitialProgress({ cfi: '', percentage: 0 }, { cfi: '', percentage: 0.4 })).toEqual({ cfi: '', percentage: 0.4 });
    expect(chooseInitialProgress({ percentage: 0.3 }, null)).toEqual({ percentage: 0.3 });
  });
  it('prefers the position further ahead by more than 2%, else this device', () => {
    const local = { cfi: 'epubcfi(/6/4)', percentage: 0.2 };
    expect(chooseInitialProgress(local, { percentage: 0.5 })).toEqual({ percentage: 0.5 });
    expect(chooseInitialProgress(local, { cfi: 'epubcfi(/6/8)', percentage: 0.21 })).toBe(local);
    expect(chooseInitialProgress({ percentage: 0.6 }, { cfi: 'epubcfi(/6/8)', percentage: 0.3 })).toEqual({ percentage: 0.6 });
  });
  it('treats an empty position as none', () => {
    expect(hasPosition({ cfi: '', percentage: 0 })).toBe(false);
    expect(chooseInitialProgress(null, null)).toBeNull();
  });
});

describe('planResume', () => {
  it('opens at the CFI when there is one', () => {
    expect(planResume({ cfi: 'epubcfi(/6/4)', percentage: 0.25, chapter: 'Two' })).toEqual({ kind: 'cfi', cfi: 'epubcfi(/6/4)', percentage: 0.25, chapter: 'Two' });
  });
  it('resumes by percentage when there is no CFI', () => {
    expect(planResume({ cfi: '', percentage: 0.42 })).toEqual({ kind: 'percentage', percentage: 0.42, chapter: '' });
  });
  it('opens at the start when nothing is saved', () => {
    expect(planResume({ cfi: '', percentage: 0 })).toEqual({ kind: 'start' });
    expect(planResume(null)).toEqual({ kind: 'start' });
  });
});

describe('canSaveProgress', () => {
  it('saves only once the saved position is on screen and no restore is in flight', () => {
    expect(canSaveProgress(false, false)).toBe(false);
    expect(canSaveProgress(true, true)).toBe(false);
    expect(canSaveProgress(true, false)).toBe(true);
  });
});

describe('opening at a percentage', () => {
  it('waits for the place when only a percentage is saved, and starts at once otherwise', () => {
    expect(waitsForLocations(planResume({ percentage: 0.3 }))).toBe(true);
    expect(waitsForLocations(planResume({ cfi: 'epubcfi(/6/4)', percentage: 0.3 }))).toBe(false);
    expect(waitsForLocations(planResume(null))).toBe(false);
  });
  it('names the place while it loads', () => {
    expect(openingLabel(0.304)).toBe('Opening at 30%');
    expect(openingLabel(0)).toBe('Loading book...');
  });
});
