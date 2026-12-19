import { describe, expect, it } from 'vitest';
import { blendPace, DEFAULT_WPM, locationsLeftInChapter, minutesFor, paceFromTurn, timeLeftLabel, usablePace } from './reading-pace';

describe('paceFromTurn', () => {
  it('turns words and time into words per minute', () => {
    expect(paceFromTurn(260, 60_000)).toBe(260);
    expect(paceFromTurn(260, 30_000)).toBe(520);
  });
  it('ignores a flick, a long break and an impossible pace', () => {
    expect(paceFromTurn(260, 1_000)).toBeNull();
    expect(paceFromTurn(260, 600_000)).toBeNull();
    expect(paceFromTurn(10, 200_000)).toBeNull();
    expect(paceFromTurn(0, 30_000)).toBeNull();
  });
});

describe('blendPace', () => {
  it('starts at the first sample and then moves slowly', () => {
    expect(blendPace(null, 300)).toBe(300);
    expect(blendPace(200, 400)).toBe(230);
  });
});

describe('minutesFor', () => {
  it('rounds up and falls back to 250 wpm', () => {
    expect(minutesFor(2500, 250)).toBe(10);
    expect(minutesFor(2501, 250)).toBe(11);
    expect(minutesFor(500, 0)).toBe(2);
    expect(minutesFor(0, 250)).toBe(0);
    expect(usablePace(null)).toBe(DEFAULT_WPM);
    expect(usablePace(10)).toBe(DEFAULT_WPM);
    expect(usablePace(320)).toBe(320);
  });
});

describe('locationsLeftInChapter', () => {
  const starts = [1, 20, null, 60];
  it('runs to the next chapter that starts after the page', () => {
    expect(locationsLeftInChapter(starts, 0, 5, 100)).toBe(14);
    expect(locationsLeftInChapter(starts, 1, 25, 100)).toBe(34);
  });
  it('runs to the end of the book for the last chapter', () => {
    expect(locationsLeftInChapter(starts, 3, 90, 100)).toBe(10);
  });
  it('is unknown without a chapter or pages', () => {
    expect(locationsLeftInChapter(starts, -1, 5, 100)).toBeNull();
    expect(locationsLeftInChapter(starts, 0, 0, 100)).toBeNull();
  });
});

describe('timeLeftLabel', () => {
  it('says both', () => {
    expect(timeLeftLabel(8, 250)).toBe('8 min left in chapter · 4 h 10 min in book');
  });
  it('says one', () => {
    expect(timeLeftLabel(0, 45)).toBe('45 min left');
    expect(timeLeftLabel(8, 0)).toBe('8 min left in chapter');
    expect(timeLeftLabel(0, 0)).toBeUndefined();
  });
});
