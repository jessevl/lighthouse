/**
 * @file lighthouseLine.test.ts
 * @description Lighthouse's own line drawings register beside Frameer's set: none reuses a name Frameer draws (Frameer refuses that when the module loads), and each one renders.
 */
import { describe, expect, it } from 'vitest';
import { allLineNames, lineMarkup } from '@frameer/icons/line.ts';
import { LIGHTHOUSE_LINE_NAMES } from './lighthouseLine';

describe('lighthouseLine', () => {
  it('draws only names Frameer does not draw', () => {
    const frameer = new Set<string>(allLineNames());
    expect(LIGHTHOUSE_LINE_NAMES.filter((name) => frameer.has(name))).toEqual([]);
  });

  it('renders every Lighthouse drawing', () => {
    for (const name of LIGHTHOUSE_LINE_NAMES) expect(lineMarkup(name, 't', 20).inner).toContain('<path');
  });

  it('keeps the solid player marks under their own names', () => {
    expect(LIGHTHOUSE_LINE_NAMES).toEqual(expect.arrayContaining(['playsolid', 'pausesolid', 'volumeoff', 'dockfloat', 'defaultplayer']));
  });
});
