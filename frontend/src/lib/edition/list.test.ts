import { describe, expect, it } from 'vitest';
import { gridFor } from './grid';
import { evenTake, LIST_TITLE_MAX, LIST_TITLE_MIN, listFits, listHeight, listStyle } from './list';

// A 390 px phone's page: 2 x 6.
const phone = gridFor(366, 626, { phone: true });
const titles = (n: number, title: string) => Array.from({ length: n }, () => title);

describe('the phone list', () => {
  it('fits more short headlines than long ones in the same height', () => {
    const h = listHeight(phone, false);
    const short = listFits(phone, titles(20, 'L4 in small pieces'), h, 12);
    const long = listFits(phone, titles(20, 'Search Smuggling: How Your AI Rigs Its Research to Prove Its Point, and what to do'), h, 12);
    expect(short).toBeGreaterThanOrEqual(10);
    expect(long).toBeLessThan(short);
    expect(long).toBeGreaterThanOrEqual(5);
  });

  it('leaves the band and the pill their room', () => {
    expect(listHeight(phone, true)).toBeLessThan(listHeight(phone, false));
    expect(listFits(phone, titles(3, 'x'), 0, 12)).toBe(1);
  });

  it('shares a section evenly between pages', () => {
    expect(evenTake(9, 5)).toBe(5);
    expect(evenTake(9, 12)).toBe(6);
    expect(evenTake(9, 19)).toBe(7);
    expect(evenTake(0, 4)).toBe(1);
  });

  it('fills a short list with excerpts first, then a bigger headline; a full one stays small', () => {
    const h = listHeight(phone, false);
    const few = listStyle(phone, [1, 2, 3, 4].map(() => ({ title: 'Notes on the TRACE Act', excerpt: 'An excerpt that runs for a while and then some more.' })), h);
    expect(few.dekLines).toBe(2);
    expect(few.titlePx).toBe(LIST_TITLE_MAX);
    const full = listStyle(phone, Array.from({ length: 12 }, () => ({ title: 'Notes on the TRACE Act', excerpt: '' })), h);
    expect(full.titlePx).toBe(LIST_TITLE_MIN);
  });
});
