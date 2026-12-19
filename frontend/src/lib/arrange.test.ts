import { describe, expect, it } from 'vitest';
import { arrangeStories, frontLead } from './arrange';

// Saturday 14 March 2026, 15:00 local.
const NOW = new Date(2026, 2, 14, 15, 0);
const story = (id: string, date: Date, pic = true) => ({ id, pic, published_at: date.toISOString() });
const hasPic = (s: { pic: boolean }) => s.pic;

// Newest first: two this afternoon, two this morning, one yesterday, one older.
const items = [
  story('1', new Date(2026, 2, 14, 14, 0), false),
  story('2', new Date(2026, 2, 14, 13, 0)),
  story('3', new Date(2026, 2, 14, 9, 0)),
  story('4', new Date(2026, 2, 14, 8, 0), false),
  story('5', new Date(2026, 2, 13, 20, 0)),
  story('6', new Date(2026, 1, 1, 8, 0)),
];

describe('arrangeStories', () => {
  it('leaves a plain list as one run of rows', () => {
    const plain = arrangeStories(items, 'plain', ['2', '3'], NOW);
    expect(plain.lead).toEqual([]);
    expect(plain.groups).toEqual([{ key: 'all', items }]);
    expect(plain.order).toBe(items);
  });

  it('groups a front page by time, with each of today\'s groups saying since when', () => {
    const front = arrangeStories(items, 'front', [], NOW);
    expect(front.groups.map((g) => g.label)).toEqual(['This afternoon', 'This morning', 'Yesterday', 'Older']);
    expect(front.groups[0].sub).toMatch(/^since /);
    expect(front.groups[2].sub).toBeUndefined();
    expect(front.order.map((s) => s.id)).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('lifts the lead out of the groups and walks it first', () => {
    const front = arrangeStories(items, 'front', ['2', '3'], NOW);
    expect(front.lead.map((s) => s.id)).toEqual(['2', '3']);
    expect(front.groups.flatMap((g) => g.items).map((s) => s.id)).toEqual(['1', '4', '5', '6']);
    expect(front.order.map((s) => s.id)).toEqual(['2', '3', '1', '4', '5', '6']);
  });

  it('ignores lead ids that are not in the list', () => {
    expect(arrangeStories(items, 'front', ['99', '5'], NOW).lead.map((s) => s.id)).toEqual(['5']);
  });
});

describe('frontLead', () => {
  it('takes the freshest stories with a picture', () => {
    expect(frontLead(items, 4, hasPic)).toEqual(['2', '3', '5', '6']);
    expect(frontLead(items, 1, hasPic)).toEqual(['2']);
    expect(frontLead(items, 0, hasPic)).toEqual([]);
  });

  it('has no lead for a short list or one that runs oldest first', () => {
    expect(frontLead(items.slice(0, 3), 4, hasPic)).toEqual([]);
    expect(frontLead([...items].reverse(), 4, hasPic)).toEqual([]);
  });
});
