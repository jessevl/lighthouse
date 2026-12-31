/**
 * @file phone.test.ts
 * @description The phone's page rules: how many stories a page takes, how tall the front page's picture is, and what a short stage gives up first.
 */
import { describe, expect, it } from 'vitest';
import { gridFor } from './grid';
import { coverExtras, leadType, listTake, phoneCoverSlots, phoneListSlots, pictureHeight, PICTURE_MIN, planPhoneSection, rowHeight, TITLE_LINES_MAX } from './phone';
import { makeBinding } from './test-fixtures';
import type { EditionSection, StoryCard } from './types';

/** A 390 x 844 phone's page: the window less its header, tab bar, foot row and the 12 px edges. */
const phone = gridFor(366, 622, { phone: true });
const base = Object.values(makeBinding({ count: 40 }).cards)[0];
const card = (id: number, over: Partial<StoryCard> = {}): StoryCard => ({ ...base, id: String(id), title: 'Harbour ferries go electric', picture: null, ...over });
const stories = (n: number, over: Partial<StoryCard> = {}) => Array.from({ length: n }, (_, i) => card(i + 1, over));
const TWO_LINES = 'Electric ferries cross the northern harbour from today';
const section: EditionSection = { id: 'folder:1', kind: 'folder', title: 'World', folderId: '1', storyIds: [] };
const plan = (cards: StoryCard[], anchor: string | null = null) =>
  planPhoneSection(phone, section, Object.fromEntries(cards.map((c) => [c.id, c])), cards.map((c) => c.id), anchor).map((p) => p.ids);

describe('the front page', () => {
  it('shows the lead under a tall picture and the next stories that leave it its height', () => {
    const lead = card(1, { title: TWO_LINES });
    const next = stories(5, { title: TWO_LINES });
    const n = coverExtras(phone, lead, next);
    expect(n).toBe(2);
    expect(pictureHeight(phone, lead, next.slice(0, n))).toBeGreaterThanOrEqual(PICTURE_MIN);
    expect(pictureHeight(phone, lead, next.slice(0, n + 1))).toBeLessThan(PICTURE_MIN);
  });

  it('never makes the picture taller than two thirds of its width, however tall the phone', () => {
    const tall = gridFor(366, 1000, { phone: true });
    expect(pictureHeight(tall, card(1), [])).toBe(242);
    expect(coverExtras(tall, card(1), stories(8))).toBe(3);
  });

  it('gives up the other stories first on a short stage, then the picture', () => {
    const short = gridFor(366, 400, { phone: true });
    expect(coverExtras(short, card(1), stories(5))).toBe(0);
    expect(pictureHeight(short, card(1), [])).toBeGreaterThan(0);
    const low = gridFor(366, 260, { phone: true });
    expect(pictureHeight(low, card(1), [])).toBe(0);
    expect(coverExtras(low, card(1), stories(5))).toBe(1);
  });

  it('sets a long lead headline a step smaller', () => {
    expect(leadType(TWO_LINES, 366)).toMatchObject({ px: 25, lines: 3 });
    expect(leadType('word '.repeat(24), 366).px).toBe(21);
    expect(leadType('word '.repeat(90), 366).lines).toBe(TITLE_LINES_MAX);
  });

  it('numbers the lead and the stories after it in reading order', () => {
    const slots = phoneCoverSlots(phone, stories(6));
    expect(slots.map((s) => [s.storyId, s.role, s.n])).toEqual([['1', 'lead', 1], ['2', 'side', 2], ['3', 'side', 3], ['4', 'side', 4]].slice(0, slots.length));
    expect(phoneCoverSlots(phone, [])).toEqual([]);
  });
});

describe('a list page', () => {
  it('takes fewer stories when their headlines are long or they have pictures', () => {
    const short = listTake(phone, stories(20));
    expect(short).toBe(7);
    expect(listTake(phone, stories(20, { title: TWO_LINES }))).toBeLessThan(short);
    expect(listTake(phone, stories(20, { picture: 'p' }))).toBe(5);
  });

  it('never holds more height than the page has', () => {
    for (const cards of [stories(20), stories(20, { title: TWO_LINES }), stories(20, { picture: 'p', title: TWO_LINES })]) {
      const used = cards.slice(0, listTake(phone, cards)).reduce((h, c) => h + rowHeight(c, phone.width), 0);
      expect(used).toBeLessThanOrEqual(phone.height - 74);
    }
  });

  it('takes at least one story and at most the nine that have a number key', () => {
    expect(listTake(gridFor(366, 100, { phone: true }), stories(3))).toBe(1);
    expect(listTake(gridFor(366, 1600, { phone: true }), stories(20))).toBe(9);
  });

  it('never leaves one story alone on the page after', () => {
    expect(plan(stories(8)).map((ids) => ids.length)).toEqual([6, 2]);
    expect(plan(stories(7)).map((ids) => ids.length)).toEqual([7]);
  });

  it('starts a page with the anchor and keeps every story in order', () => {
    const pages = plan(stories(12), '5');
    expect(pages.some((ids) => ids[0] === '5')).toBe(true);
    expect(pages.flat()).toEqual(stories(12).map((c) => c.id));
  });

  it('numbers its stories', () => {
    expect(phoneListSlots(phone, stories(3)).map((s) => [s.role, s.n])).toEqual([['item', 1], ['item', 2], ['item', 3]]);
  });
});
