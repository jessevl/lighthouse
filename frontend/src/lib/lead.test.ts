import { describe, expect, it } from 'vitest';
import { chooseLead, LEAD_COUNT, LIST_LEAD_COUNT, pickLead, withoutLead } from './lead';

const s = (id: string, hoursAgo: number, pic: boolean) => ({ id, pic, published_at: new Date(Date.UTC(2026, 2, 14, 12 - hoursAgo)).toISOString() });
const hasPic = (e: { pic: boolean }) => e.pic;

describe('pickLead', () => {
  const items = [s('1', 1, false), s('2', 2, true), s('3', 3, true), s('4', 4, false), s('5', 5, true), s('6', 6, true), s('7', 7, true)];

  it('takes the four freshest with pictures', () => {
    expect(pickLead(items, hasPic).map((e) => e.id)).toEqual(['2', '3', '5', '6']);
  });

  it('sorts by time even when the input is not', () => {
    expect(pickLead([...items].reverse(), hasPic).map((e) => e.id)).toEqual(['2', '3', '5', '6']);
  });

  it('returns what it has when fewer than four have pictures', () => {
    expect(pickLead([s('1', 1, true), s('2', 2, false), s('3', 3, true)], hasPic).map((e) => e.id)).toEqual(['1', '3']);
    expect(pickLead([s('1', 1, false)], hasPic)).toEqual([]);
    expect(pickLead([], hasPic)).toEqual([]);
  });
});

describe('chooseLead', () => {
  it('leaves a short list or a count of 0 without a lead', () => {
    const three = [s('1', 1, true), s('2', 2, true), s('3', 3, true)];
    expect(chooseLead(three, hasPic, LEAD_COUNT)).toEqual([]);
    expect(chooseLead([...three, s('4', 4, true)], hasPic, 0)).toEqual([]);
  });

  it('picks from a list of four or more', () => {
    const four = [s('1', 1, false), s('2', 2, true), s('3', 3, true), s('4', 4, true)];
    expect(chooseLead(four, hasPic, LEAD_COUNT).map((e) => e.id)).toEqual(['2', '3', '4']);
    expect(chooseLead(four, hasPic, LIST_LEAD_COUNT).map((e) => e.id)).toEqual(['2']);
  });
});

describe('withoutLead', () => {
  it('removes the lead from the list and keeps order', () => {
    const items = [s('1', 1, true), s('2', 2, true), s('3', 3, false)];
    const lead = pickLead(items, hasPic, 1);
    expect(withoutLead(items, lead).map((e) => e.id)).toEqual(['2', '3']);
  });
});
