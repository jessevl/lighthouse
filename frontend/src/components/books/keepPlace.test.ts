/**
 * @file keepPlace.test.ts
 * @description The place-keeping rules: which position is held, which block is marked, and that a new mark replaces the old one.
 */
import { describe, it, expect } from 'vitest';
import { PLACE_ATTR, blockOf, firstBlockAt, holdBlock, releasePlace, scrollToLeftPage } from './keepPlace';

const el = (id: string): HTMLElement => {
  const e = document.getElementById(id);
  if (!e) throw new Error(id);
  return e;
};
const page = () => {
  document.body.innerHTML = '<h2 id="h">Chapter</h2><p id="a">First <em id="e">para</em></p><p id="b">Second</p>';
  return document;
};

describe('blockOf', () => {
  it('finds the paragraph around an inline element or a text node', () => {
    page();
    expect(blockOf(el('e'))?.id).toBe('a');
    expect(blockOf(el('e').firstChild)?.id).toBe('a');
  });
  it('gives null at the body or for nothing', () => {
    expect(blockOf(document.body)).toBeNull();
    expect(blockOf(null)).toBeNull();
  });
});

describe('holdBlock', () => {
  it('marks the block so it starts a column, and replaces an earlier mark', () => {
    page();
    holdBlock(el('a'));
    expect(el('a').style.getPropertyValue('break-before')).toBe('column');
    holdBlock(el('b'));
    expect(el('a').hasAttribute(PLACE_ATTR)).toBe(false);
    expect(el('a').style.getPropertyValue('break-before')).toBe('');
    expect(el('b').hasAttribute(PLACE_ATTR)).toBe(true);
  });
  it('release clears the mark', () => {
    page();
    holdBlock(el('h')); releasePlace(document);
    expect(document.querySelector(`[${PLACE_ATTR}]`)).toBeNull();
  });
});

describe('firstBlockAt', () => {
  it('returns the first block met going down the edge, skipping margins', () => {
    page();
    const hits: number[] = [];
    const found = firstBlockAt((_x, y) => { hits.push(y); return y >= 24 ? el('e') : null; }, 60, 0, 100, 8);
    expect(found?.id).toBe('a');
    expect(hits).toEqual([0, 8, 16, 24]);
  });
  it('is null when nothing is there', () => {
    expect(firstBlockAt(() => null, 60, 0, 40)).toBeNull();
  });
});

describe('scrollToLeftPage', () => {
  it('is 0 for a block already at the left page edge, within a pixel', () => {
    expect(scrollToLeftPage(48, 48)).toBe(0);
    expect(scrollToLeftPage(49, 48)).toBe(0);
  });
  it('moves on by the distance for a block on the right page or between pages', () => {
    expect(scrollToLeftPage(768, 48)).toBe(720);
    expect(scrollToLeftPage(-106, 48)).toBe(-154);
  });
});
