import { describe, expect, it } from 'vitest';
import { gridOf } from './grid';
import { firstStoryOfSlots, MORE_TILE_ID, PAGE_TEMPLATES, TEMPLATES, titleOverlap, type PickCtx, type TileInfo } from './templates';
import { makeBinding } from './test-fixtures';
import type { Grid, Slot, StoryCard, TemplateId } from './types';

const cards = Object.values(makeBinding({ count: 120 }).cards);
const pictured = cards.filter((c) => c.picture);

const REFERENCE: [number, number][] = [[7, 6], [6, 4], [4, 6], [2, 5]];
const ctxFor = (grid: Grid, over: Partial<PickCtx> = {}): PickCtx => ({ grid, band: false, start: null, quoteStoryId: null, quoteUsed: false, tail: false, pictures: 12, ...over });

function inside(slots: Slot[], grid: Grid) {
  for (const s of slots) {
    expect(s.col).toBeGreaterThanOrEqual(0);
    expect(s.row).toBeGreaterThanOrEqual(0);
    expect(s.colSpan).toBeGreaterThanOrEqual(1);
    expect(s.rowSpan).toBeGreaterThanOrEqual(1);
    expect(s.col + s.colSpan).toBeLessThanOrEqual(grid.cols);
    expect(s.row + s.rowSpan).toBeLessThanOrEqual(grid.rows);
  }
}
function noOverlap(slots: Slot[]) {
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i];
      const b = slots[j];
      const apart = a.col + a.colSpan <= b.col || b.col + b.colSpan <= a.col || a.row + a.rowSpan <= b.row || b.row + b.rowSpan <= a.row;
      expect(apart).toBe(true);
    }
  }
}

describe('Briefing tail', () => {
  it('sets a page of fewer stories than a Briefing holds as tiles, a full one as list items', () => {
    const grid = gridOf(7, 6);
    const short = cards.filter((c) => c.title.length < 60);
    const tail = TEMPLATES.briefing.place(grid, short.slice(0, 3), { band: false, force: true }) ?? [];
    expect(tail.filter((s) => s.storyId !== null).map((s) => s.role)).toEqual(['side', 'side', 'side']);
    const full = TEMPLATES.briefing.place(grid, short.slice(0, 6), { band: false, force: true }) ?? [];
    expect(full.filter((s) => s.storyId !== null).every((s) => s.role === 'item')).toBe(true);
  });
});

describe('capacities', () => {
  const table: Record<TemplateId, number[]> = {
    lead3: [5, 5, 3, 3],
    mosaic: [5, 5, 5, 0],
    duo: [2, 2, 2, 2],
    spotlight: [1, 1, 1, 1],
    quote: [1, 1, 1, 1],
    briefing: [9, 9, 9, 5],
    opener: [3, 3, 3, 2],
    cover: [6, 6, 4, 2],
  };
  for (const [id, expected] of Object.entries(table) as [TemplateId, number[]][]) {
    it(`${id} holds ${expected.join(' / ')} at 7x6 / 6x4 / 4x6 / 2x5`, () => {
      expect(REFERENCE.map(([c, r]) => TEMPLATES[id].capacity(gridOf(c, r)))).toEqual(expected);
    });
  }
  it('Briefing starts at 5 on wide grids and 3 on the phone grid', () => {
    expect(REFERENCE.map(([c, r]) => TEMPLATES.briefing.minCapacity(gridOf(c, r)))).toEqual([5, 5, 5, 3]);
  });
  it('Mosaic needs at least 4 columns, Duo stacks under 4 columns and then needs 4 rows', () => {
    expect(TEMPLATES.mosaic.capacity(gridOf(3, 6))).toBe(0);
    expect(TEMPLATES.duo.capacity(gridOf(3, 3))).toBe(0);
    expect(TEMPLATES.duo.capacity(gridOf(3, 4))).toBe(2);
    expect(TEMPLATES.duo.capacity(gridOf(4, 3))).toBe(2);
  });
  it('a band takes a row away', () => {
    expect(TEMPLATES.lead3.capacity(gridOf(4, 4), true)).toBe(0);
    expect(TEMPLATES.lead3.capacity(gridOf(4, 5), true)).toBe(3);
  });
  it('the picture-heavy templates are Cover, Lead and three and Mosaic', () => {
    const heavy = (Object.keys(TEMPLATES) as TemplateId[]).filter((id) => TEMPLATES[id].pictureHeavy).sort();
    expect(heavy).toEqual(['cover', 'lead3', 'mosaic']);
  });
});

describe('place', () => {
  it('never puts a slot outside the grid or on another slot', () => {
    for (let cols = 2; cols <= 8; cols++) {
      for (let rows = 3; rows <= 7; rows++) {
        for (const band of [false, true]) {
          const grid = gridOf(cols, rows);
          for (const id of PAGE_TEMPLATES) {
            const spec = TEMPLATES[id];
            const cap = spec.capacity(grid, band);
            if (cap === 0) continue;
            for (let k = Math.max(1, spec.minCapacity(grid, band)); k <= cap; k++) {
              const slots = spec.place(grid, pictured.slice(0, k), { band, force: true });
              if (!slots) continue;
              expect(slots.length).toBe(k);
              inside(slots, grid);
              noOverlap(slots);
              if (band) for (const s of slots) expect(s.row).toBeGreaterThanOrEqual(1);
            }
          }
          const tiles: TileInfo[] = Array.from({ length: 9 }, (_, i) => ({ sectionId: `s${i}`, title: `S${i}`, bestTitle: `Best ${i}`, count: 3, left: 3 }));
          for (const n of [0, 1, 3, 6, 9]) {
            const slots = defined(TEMPLATES.cover.place(grid, [pictured[0]], { band: false, tiles: tiles.slice(0, n) }));
            inside(slots, grid);
            noOverlap(slots);
          }
          const op = defined(TEMPLATES.opener.place(grid, pictured.slice(0, 3), { band: false, sectionId: 's', sectionTitle: 'Section', force: true }));
          inside(op, grid);
          noOverlap(op);
        }
      }
    }
  });

  it('numbers stories 1-9 in focus order (left to right, then top to bottom)', () => {
    const grid = gridOf(7, 6);
    const slots = defined(TEMPLATES.briefing.place(grid, pictured.slice(0, 9), { band: false, force: true }));
    const byFocus = [...slots].sort((a, b) => a.row - b.row || a.col - b.col);
    expect(byFocus.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(firstStoryOfSlots(slots)).toBe(byFocus[0].storyId);
  });

  it('gives every slot a fit', () => {
    const grid = gridOf(6, 4);
    for (const s of defined(TEMPLATES.lead3.place(grid, pictured.slice(0, 4), { band: false, force: true }))) {
      expect(s.fit.titlePx).toBeGreaterThan(0);
      expect(s.fit.titleLines).toBeGreaterThan(0);
    }
  });

  it('returns null when a title cannot fit', () => {
    const grid = gridOf(2, 5, { phone: true });
    const long: StoryCard = { ...pictured[0], title: 'word '.repeat(60) };
    expect(TEMPLATES.briefing.place(grid, [long, ...pictured.slice(1, 5)], { band: false })).toBeNull();
    expect(TEMPLATES.briefing.place(grid, [long, ...pictured.slice(1, 5)], { band: false, force: true })).not.toBeNull();
  });

  it('cover: the lead plus one list block that holds the sections', () => {
    const grid = gridOf(4, 6);
    const tiles: TileInfo[] = Array.from({ length: 7 }, (_, i) => ({ sectionId: `s${i}`, title: `S${i}`, bestTitle: `Best ${i}`, count: 4, left: 4 }));
    const slots = defined(TEMPLATES.cover.place(grid, [pictured[0]], { band: false, tiles }));
    expect(slots.filter((s) => s.role === 'lead')).toHaveLength(1);
    const list = slots.filter((s) => s.role === 'section');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ storyId: null, col: 2, colSpan: 2, rowSpan: 6 });
    expect(slots.some((s) => s.sectionId === MORE_TILE_ID)).toBe(false);
    const none = defined(TEMPLATES.cover.place(grid, [pictured[0]], { band: false, tiles: [] }));
    expect(none.filter((s) => s.role === 'section')).toHaveLength(0);
    const phone = defined(TEMPLATES.cover.place(gridOf(2, 5, { phone: true }), [pictured[0]], { band: false, tiles }));
    expect(phone.find((s) => s.role === 'lead')).toMatchObject({ row: 0, rowSpan: 2 });
    expect(phone.find((s) => s.role === 'section')).toMatchObject({ row: 2, rowSpan: 3, colSpan: 2 });
  });

  it('opener: a header and 3 teasers (2 on a two-column grid)', () => {
    const wide = defined(TEMPLATES.opener.place(gridOf(6, 4), pictured.slice(0, 3), { band: false, sectionId: 'x', sectionTitle: 'News' }));
    expect(wide.filter((s) => s.role === 'teaser')).toHaveLength(3);
    expect(wide.find((s) => s.role === 'section')).toMatchObject({ sectionId: 'x', storyId: null });
    const phone = defined(TEMPLATES.opener.place(gridOf(2, 5), pictured.slice(0, 2), { band: false, sectionId: 'x', sectionTitle: 'News' }));
    expect(phone.filter((s) => s.role === 'teaser')).toHaveLength(2);
  });
});

describe('pick (what each template needs)', () => {
  const grid = gridOf(7, 6);
  const plain = (over: Partial<StoryCard>): StoryCard => ({ ...cards[0], picture: null, strongPicture: false, quote: null, minutes: 5, excerpt: 'A dek.', ...over });

  it('lead3 needs a picture for the lead, and prefers a strong one', () => {
    const noPics = Array.from({ length: 6 }, (_, i) => plain({ id: String(i + 1) }));
    expect(TEMPLATES.lead3.pick(noPics, ctxFor(grid))).toBeNull();
    const win = [plain({ id: '1' }), plain({ id: '2', picture: 'a', strongPicture: false }), plain({ id: '3', picture: 'b', strongPicture: true }), plain({ id: '4' }), plain({ id: '5' })];
    const picks = defined(TEMPLATES.lead3.pick(win, ctxFor(grid)));
    expect(picks[0].id).toBe('3');
    expect(picks).toHaveLength(5);
  });

  it('lead3 takes a short page at the tail but not a single story', () => {
    expect(TEMPLATES.lead3.pick([plain({ id: '1', picture: 'a' })], ctxFor(grid))).toBeNull();
    expect(TEMPLATES.lead3.pick([plain({ id: '1', picture: 'a' }), plain({ id: '2' })], ctxFor(grid))).toHaveLength(2);
  });

  it('mosaic needs 5 pictures and puts the most recent in the big tile', () => {
    const win = Array.from({ length: 6 }, (_, i) => plain({ id: String(i + 1), picture: 'p', publishedAt: new Date(2026, 9, 26, 10 + (i === 3 ? 5 : 0), i).toISOString() }));
    const picks = defined(TEMPLATES.mosaic.pick(win, ctxFor(grid)));
    expect(picks).toHaveLength(5);
    expect(picks[0].id).toBe('4');
    expect(TEMPLATES.mosaic.pick(win.slice(0, 4), ctxFor(grid))).toBeNull();
    expect(TEMPLATES.mosaic.pick(win, ctxFor(gridOf(2, 5)))).toBeNull();
  });

  it('spotlight needs a story of 12 minutes or more', () => {
    const win = [plain({ id: '1', minutes: 11 }), plain({ id: '2', minutes: 12 }), plain({ id: '3', minutes: 30 })];
    expect(defined(TEMPLATES.spotlight.pick(win, ctxFor(grid)))[0].id).toBe('2');
    expect(TEMPLATES.spotlight.pick([win[0]], ctxFor(grid))).toBeNull();
  });

  it('duo needs two stories with deks and prefers titles that overlap', () => {
    const win = [
      plain({ id: '1', title: 'Electric ferries cross the northern harbour' }),
      plain({ id: '2', title: 'Gardening in the shade' }),
      plain({ id: '3', title: 'Why the harbour ferries went electric' }),
      plain({ id: '4', title: 'No dek here', excerpt: '' }),
    ];
    expect(defined(TEMPLATES.duo.pick(win, ctxFor(grid))).map((c) => c.id)).toEqual(['1', '3']);
    expect(TEMPLATES.duo.score(defined(TEMPLATES.duo.pick(win, ctxFor(grid))), ctxFor(grid))).toBeGreaterThan(TEMPLATES.duo.score([win[0], win[1]], ctxFor(grid)));
    expect(TEMPLATES.duo.pick([win[0], win[3]], ctxFor(grid))).toBeNull();
  });

  it('titleOverlap is a Jaccard score of the significant words', () => {
    expect(titleOverlap('Electric ferries cross harbour', 'Electric ferries cross harbour')).toBe(1);
    expect(titleOverlap('alpha beta gamma', 'delta epsilon zeta')).toBe(0);
    expect(titleOverlap('a b', 'c d')).toBe(0);
  });

  it('quote needs a real quote, once per edition', () => {
    const win = [plain({ id: '1' }), plain({ id: '2', quote: 'A line worth setting on a page by itself, said by someone.' })];
    expect(defined(TEMPLATES.quote.pick(win, ctxFor(grid)))[0].id).toBe('2');
    expect(TEMPLATES.quote.pick(win, ctxFor(grid, { quoteUsed: true }))).toBeNull();
    expect(TEMPLATES.quote.pick(win, ctxFor(grid, { quoteStoryId: '99' }))).toBeNull();
    expect(TEMPLATES.quote.pick([win[0]], ctxFor(grid))).toBeNull();
  });

  it('briefing takes short and picture-less stories first, and at least its minimum unless it is the tail', () => {
    const win = Array.from({ length: 8 }, (_, i) => plain({ id: String(i + 1), picture: i % 2 ? 'p' : null, minutes: i === 6 ? 1 : 6 }));
    const picks = defined(TEMPLATES.briefing.pick(win, ctxFor(grid)));
    expect(picks).toHaveLength(8);
    expect(picks.slice(0, 4).every((c) => c.minutes < 3 || !c.picture)).toBe(true);
    expect(TEMPLATES.briefing.pick(win.slice(0, 3), ctxFor(grid))).toBeNull();
    expect(TEMPLATES.briefing.pick(win.slice(0, 3), ctxFor(grid, { tail: true }))).toHaveLength(3);
  });

  it('with a start story, the page starts with it', () => {
    const win = [plain({ id: '1', picture: 'a', minutes: 20, excerpt: 'dek', quote: 'A line worth setting on a page by itself, said by someone.' }), plain({ id: '2', picture: 'b' }), plain({ id: '3', picture: 'c', strongPicture: true }), plain({ id: '4', picture: 'd' }), plain({ id: '5', picture: 'e' }), plain({ id: '6', picture: 'f' })];
    for (const id of ['lead3', 'mosaic', 'spotlight', 'duo', 'quote', 'briefing'] as const) {
      const picks = defined(TEMPLATES[id].pick(win, ctxFor(grid, { start: '1' })));
      expect(picks[0].id).toBe('1');
      const slots = defined(TEMPLATES[id].place(grid, picks, { band: false, force: true }));
      expect(firstStoryOfSlots(slots)).toBe('1');
    }
  });
});

/** Narrows a value the test has just arranged to exist; a miss fails the test with a clear message instead of a TypeError later. */
function defined<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value');
  return value;
}
