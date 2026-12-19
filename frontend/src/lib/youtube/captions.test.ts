/**
 * @file captions.test.ts
 * @description The cue at a time, the track to start with and the menu's names for tracks.
 */
import { describe, expect, it } from 'vitest';
import { cueAt, pickTrack, trackKey, trackLabel } from './captions';

const cues = [
  { s: 500, e: 3000, t: 'one' },
  { s: 3500, e: 5000, t: 'two' },
  { s: 4000, e: 6000, t: 'three' },
];

describe('cueAt', () => {
  it('finds the cue that covers the time and nothing in the gaps', () => {
    expect(cueAt(cues, 0.2)).toBeNull();
    expect(cueAt(cues, 0.5)?.t).toBe('one');
    expect(cueAt(cues, 3.2)).toBeNull();
    expect(cueAt(cues, 3.6)?.t).toBe('two');
    expect(cueAt(cues, 6.5)).toBeNull();
  });
  it('shows the latest started cue where two overlap', () => {
    expect(cueAt(cues, 4.5)?.t).toBe('three');
  });
  it('is null without cues', () => {
    expect(cueAt(null, 1)).toBeNull();
    expect(cueAt([], 1)).toBeNull();
  });
});

describe('tracks', () => {
  const tracks = [
    { lang: 'en', name: 'English (auto-generated)', auto: true },
    { lang: 'nl', name: 'Nederlands', auto: false },
    { lang: 'en', name: 'English', auto: false },
  ];
  it('names automatic tracks once', () => {
    expect(trackLabel(tracks[0])).toBe('English (auto-generated)');
    expect(trackLabel({ lang: 'fr', name: 'Français', auto: true })).toBe('Français (auto-generated)');
    expect(trackLabel(tracks[1])).toBe('Nederlands');
  });
  it('starts with the earlier pick, then a written track in the browser language, then an automatic one', () => {
    expect(pickTrack(tracks, trackKey(tracks[1]), 'en-US')?.lang).toBe('nl');
    expect(pickTrack(tracks, null, 'en-GB')?.name).toBe('English');
    expect(pickTrack([tracks[0], tracks[1]], null, 'en')?.auto).toBe(true);
    expect(pickTrack([tracks[1]], null, 'de')?.lang).toBe('nl');
    expect(pickTrack([], null, 'en')).toBeNull();
  });
});
