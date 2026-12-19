import { describe, expect, it } from 'vitest';
import { dockEdge, lookupHint, lookupTerm, panelSide } from './selection-dock';

const rect = (left: number, right: number, top: number, bottom = top + 24) => ({ left, right, top, bottom });

describe('lookupHint', () => {
  it('takes up to three words and says why not beyond', () => {
    expect(lookupHint('delicacy')).toBeNull();
    expect(lookupHint('a rolling stone')).toBeNull();
    expect(lookupHint('the delicacy of your feelings')).toMatch(/up to 3 words/);
  });
  it('trims punctuation from the term', () => {
    expect(lookupTerm('“delicacy,”')).toBe('delicacy');
    expect(lookupTerm('by  the\nway.')).toBe('by the way');
  });
});

describe('dockEdge', () => {
  it('keeps the preferred edge when the selection is clear of the bar', () => {
    expect(dockEdge(rect(80, 330, 190), 'top', 900, 46)).toBe('top');
    expect(dockEdge(rect(80, 330, 190), 'bottom', 844, 46)).toBe('bottom');
  });
  it('flips to the other edge when the selection reaches the bar', () => {
    expect(dockEdge(rect(80, 330, 20), 'top', 900, 46)).toBe('bottom');
    expect(dockEdge(rect(80, 330, 800), 'bottom', 844, 46)).toBe('top');
  });
});

describe('panelSide', () => {
  it('docks away from the selection', () => {
    expect(panelSide(rect(80, 330, 190), 1440, 340)).toBe('right');
    expect(panelSide(rect(900, 1200, 190), 1440, 340)).toBe('left');
  });
  it('takes the other side when the selection reaches under the away side', () => {
    expect(panelSide(rect(700, 1300, 190), 1440, 340)).toBe('left');
  });
});
