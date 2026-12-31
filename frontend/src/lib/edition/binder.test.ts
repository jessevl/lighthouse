import { describe, expect, it } from 'vitest';
import { bindPages, BINDER_VERSION, cachePages, firstStoryOn, headlinesOf, pageOfStory, pageStarting, quoteStoryOf, sectionSummaries, storyOrder } from './binder';
import { gridFor, gridOf } from './grid';
import { TEMPLATES } from './templates';
import { bindFixture, makeBinding, makeFixture, NOW } from './test-fixtures';
import type { EditionBinding, EditionPage, Grid } from './types';

const NONE: ReadonlySet<string> = new Set();
const GRIDS: Grid[] = [gridOf(7, 6), gridOf(6, 4), gridOf(4, 6), gridOf(2, 5, { phone: true }), gridFor(1280, 760), gridFor(390, 700, { phone: true })];
const contentPages = (pages: EditionPage[]) => pages.filter((p) => p.kind === 'page');
const allIds = (b: EditionBinding, read: ReadonlySet<string> = NONE) => b.sections.flatMap((s) => s.storyIds).filter((id) => !read.has(id));

describe('bindPages: shape', () => {
  const b = makeBinding();
  const pages = bindPages(b, gridOf(7, 6), { read: NONE });

  it('starts with the cover and ends with the end page', () => {
    expect(pages[0]).toMatchObject({ index: 0, kind: 'cover', template: 'cover', sectionId: null });
    expect(pages[pages.length - 1]).toMatchObject({ kind: 'end', template: null, slots: [] });
    pages.forEach((p, i) => expect(p.index).toBe(i));
  });

  it('places every story exactly once, in section order', () => {
    const order = storyOrder(pages);
    expect(new Set(order).size).toBe(order.length);
    expect([...order].sort()).toEqual([...allIds(b)].sort());
    // Section order holds: a story of an earlier section never follows one of a later section.
    const sectionOf = new Map(b.sections.flatMap((s, i) => s.storyIds.map((id) => [id, i] as const)));
    for (let i = 1; i < order.length; i++) expect(defined(sectionOf.get(order[i]))).toBeGreaterThanOrEqual(defined(sectionOf.get(order[i - 1])));
  });

  it('gives a cover with its lead and a tile for each section', () => {
    expect(firstStoryOn(pages[0])).toBe(b.sections[0].storyIds[0]);
    const tiles = pages[0].slots.filter((s) => s.role === 'section');
    expect(tiles.length).toBeGreaterThan(0);
  });

  it('numbers sections pages and puts next on the last page of each section (null on the last)', () => {
    const bySection = new Map<string, EditionPage[]>();
    for (const p of contentPages(pages)) bySection.set(defined(p.sectionId), [...(bySection.get(defined(p.sectionId)) ?? []), p]);
    const ids = [...bySection.keys()];
    ids.forEach((id, i) => {
      const list = defined(bySection.get(id));
      list.forEach((p, k) => {
        expect(p.sectionPage).toBe(k + 1);
        expect(p.sectionPages).toBe(list.length);
        if (k < list.length - 1) expect(p.next).toBeNull();
      });
      const last = list[list.length - 1];
      if (i === ids.length - 1) expect(last.next).toBeNull();
      else {
        const following = defined(b.sections.find((s) => s.id === ids[i + 1]));
        expect(last.next).toEqual({ sectionId: following.id, title: following.title, count: following.storyIds.length });
      }
    });
  });

  it('opens a section of 5 or more stories with an Opener and gives smaller ones a band', () => {
    for (const s of b.sections) {
      const mine = contentPages(pages).filter((p) => p.sectionId === s.id);
      if (mine.length === 0) continue;
      if (s.kind !== 'briefing' && s.storyIds.length >= 5) {
        expect(mine[0].template).toBe('opener');
        expect(mine[0].band).toBe(false);
        expect(mine.slice(1).every((p) => p.template !== 'opener')).toBe(true);
      } else {
        expect(mine[0].template).not.toBe('opener');
        expect(mine[0].band).toBe(true);
      }
      expect(mine.slice(1).every((p) => !p.band)).toBe(true);
    }
  });

  it('places the Opener\'s stories there and on no later page', () => {
    const opener = defined(contentPages(pages).find((p) => p.template === 'opener'));
    const tiles = opener.slots.filter((s) => s.role === 'teaser').map((s) => defined(s.storyId));
    expect(tiles.length).toBeGreaterThan(0);
    expect(storyOrder([opener])).toEqual(tiles);
    for (const id of tiles) {
      expect(pageOfStory(pages, id)).toBe(opener.index);
      expect(contentPages(pages).filter((p) => p.slots.some((s) => s.storyId === id))).toHaveLength(1);
    }
  });
});

describe('bindPages: invariants over editions and grids', () => {
  it('places every story, never repeats a template, and never sets two picture-heavy pages in a row', () => {
    let relaxed = 0;
    let total = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const b = makeBinding({ seed, count: 60 + seed * 6, pictures: 0.2 + (seed % 5) * 0.15 });
      for (const grid of GRIDS) {
        const pages = bindPages(b, grid, { read: NONE });
        const order = storyOrder(pages);
        expect([...order].sort()).toEqual([...allIds(b)].sort());
        for (const p of pages) {
          for (const s of p.slots) {
            expect(s.col + s.colSpan).toBeLessThanOrEqual(grid.cols);
            expect(s.row + s.rowSpan).toBeLessThanOrEqual(grid.rows);
          }
        }
        // The phone's pages are all lists: these rules are about the desktop's templates.
        if (grid.phone) continue;
        for (let i = 1; i < pages.length; i++) {
          const a = pages[i - 1];
          const c = pages[i];
          if (a.kind === 'end' || c.kind === 'end' || !a.template || !c.template) continue;
          if (c.sectionId === 'briefing' && a.sectionId === 'briefing') continue; // a Briefing section is Briefing pages
          total += 1;
          if (a.template === c.template) relaxed += 1;
          else if (TEMPLATES[a.template].pictureHeavy && TEMPLATES[c.template].pictureHeavy) relaxed += 1;
        }
      }
    }
    // The rules relax only when nothing else fits, which is rare on these editions.
    expect(relaxed / total).toBeLessThan(0.02);
  });

  it('breaks the rules only when no other template could have been used', () => {
    // A big, varied edition on wide grids always has an alternative.
    const b = makeBinding({ seed: 5, count: 200, pictures: 0.6 });
    for (const grid of [gridOf(7, 6), gridOf(6, 4), gridOf(4, 6)]) {
      const pages = contentPages(bindPages(b, grid, { read: NONE }));
      for (let i = 1; i < pages.length; i++) {
        if (pages[i].sectionId === 'briefing') continue;
        expect(pages[i].template).not.toBe(pages[i - 1].template);
        expect(TEMPLATES[defined(pages[i].template)].pictureHeavy && TEMPLATES[defined(pages[i - 1].template)].pictureHeavy).toBe(false);
      }
    }
  });

  it('prefers the rhythm: a lead page comes before a close in a long section', () => {
    const b = makeBinding({ seed: 2, count: 200, pictures: 0.7 });
    const pages = contentPages(bindPages(b, gridOf(7, 6), { read: NONE }));
    for (const s of b.sections.filter((x) => x.kind === 'folder')) {
      const mine = pages.filter((p) => p.sectionId === s.id && p.template !== 'opener');
      if (mine.length < 2) continue;
      const brief = mine.findIndex((p) => p.template === 'briefing');
      const lead = mine.findIndex((p) => p.template === 'lead3' || p.template === 'mosaic');
      if (brief >= 0 && lead >= 0) expect(lead).toBeLessThan(brief);
    }
  });

  it('is deterministic, and a different date gives a different seed', () => {
    const f = makeFixture({ seed: 9, count: 120 });
    const mk = (now: Date) => bindFixture(f, now);
    const a = mk(NOW);
    const grid = gridOf(7, 6);
    expect(bindPages(a, grid, { read: NONE })).toEqual(bindPages(mk(NOW), grid, { read: NONE }));
    const seeds = new Set<number>();
    for (let d = 0; d < 10; d++) seeds.add(mk(new Date(2026, 9, 26 + d, 8, 0)).seed);
    expect(seeds.size).toBe(10);
  });

  it('binds the phone to a front page and lists: every section lists all its stories in order, the front page repeats the first ones', () => {
    const b = makeBinding({ count: 80 });
    const grid = gridFor(366, 622, { phone: true });
    const pages = bindPages(b, grid, { read: NONE });
    const order = b.sections.flatMap((s) => s.storyIds);
    const shown = pages[0].slots.map((s) => s.storyId);
    expect(shown.length).toBeGreaterThan(1);
    expect(shown).toEqual(order.slice(0, shown.length));
    for (const page of contentPages(pages)) {
      expect(page.template).toBe('briefing');
      expect(page.slots.length).toBeLessThanOrEqual(9);
    }
    for (const s of b.sections) expect(contentPages(pages).filter((p) => p.sectionId === s.id).flatMap((p) => p.slots.map((x) => x.storyId))).toEqual(s.storyIds);
    expect(storyOrder(pages)).toEqual(order);
  });

  it('gives a section that is only the lead no page of its own on the phone', () => {
    const b = makeBinding({ count: 40 });
    const [first, ...rest] = b.sections;
    const lead = { ...first, id: 'top', storyIds: first.storyIds.slice(0, 1) };
    const pages = bindPages({ ...b, sections: [lead, ...rest] }, gridFor(366, 622, { phone: true }), { read: NONE });
    expect(contentPages(pages).some((p) => p.sectionId === 'top')).toBe(false);
  });

  it('follows the height of the phone, not the plan stored for the same grid', () => {
    const b = makeBinding({ count: 80 });
    const tall = gridFor(366, 690, { phone: true });
    const short = gridFor(366, 604, { phone: true });
    expect(short.key).toBe(tall.key);
    const cached = cachePages(b, tall, bindPages(b, tall, { read: NONE }));
    expect(bindPages(cached, short, { read: NONE })).toEqual(bindPages(b, short, { read: NONE }));
  });
});

describe('bindPages: read stories and pictures', () => {
  const b = makeBinding({ count: 90 });
  const grid = gridOf(6, 4);

  it('keeps read stories on their pages, with the same layout', () => {
    const before = bindPages(b, grid, { read: NONE });
    const order = storyOrder(before);
    const lead = order[0];
    const read = new Set([lead, order[3], order[10], order[20]]);
    const pages = bindPages(b, grid, { read });
    expect(pages).toEqual(before.map((p) => (p.kind === 'cover' ? { ...p, slots: pages[0].slots } : p)));
    expect(storyOrder(pages)).toEqual(order);
    // The cover keeps its lead.
    expect(pages[0].slots.find((s) => s.role === 'lead')?.storyId).toBe(lead);
  });

  it('keeps a section whose stories are all read, counting none of them left', () => {
    const done = b.sections[1];
    const read = new Set(done.storyIds);
    const pages = bindPages(b, grid, { read });
    expect(pages.some((p) => p.sectionId === done.id)).toBe(true);
    expect(sectionSummaries(b, pages, read).find((s) => s.id === done.id)?.left).toBe(0);
  });

  it('binds an empty edition to a cover and an end page', () => {
    const empty = bindFixture({ entries: [], folders: [] }, NOW);
    const pages = bindPages(empty, grid, { read: NONE });
    expect(pages.map((p) => p.kind)).toEqual(['cover', 'end']);
  });

  it('binds a single story', () => {
    const one = bindFixture({ entries: makeFixture().entries.slice(0, 1), folders: makeFixture().folders }, NOW);
    const pages = bindPages(one, grid, { read: NONE });
    expect(storyOrder(pages)).toEqual(allIds(one));
  });

  it('an edition with no pictures uses only Opener, Duo, Quote, Spotlight and Briefing and places every story', () => {
    const plain = makeBinding({ seed: 4, count: 100, pictures: 0 });
    for (const c of Object.values(plain.cards)) c.picture = null;
    for (const grid2 of GRIDS) {
      const pages = bindPages(plain, grid2, { read: NONE });
      const used = new Set(contentPages(pages).map((p) => p.template));
      for (const t of used) expect(['opener', 'duo', 'quote', 'spotlight', 'briefing']).toContain(t);
      expect([...storyOrder(pages)].sort()).toEqual([...allIds(plain)].sort());
    }
  });
});

describe('bindPages: quote and spotlight limits', () => {
  it('sets the quote once per edition, from a real quote, and quoteStoryOf finds it', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const b = makeBinding({ seed, count: 120, pictures: 0.1, quoteAt: 4 });
      for (const grid of [gridOf(7, 6), gridOf(4, 6), gridOf(2, 5, { phone: true })]) {
        const pages = bindPages(b, grid, { read: NONE });
        const quotes = pages.flatMap((p) => p.slots.filter((s) => s.role === 'quote'));
        expect(quotes.length).toBeLessThanOrEqual(1);
        for (const q of quotes) expect(b.cards[defined(q.storyId)].quote).toBeTruthy();
        expect(quoteStoryOf(pages)).toBe(quotes[0]?.storyId ?? null);
      }
    }
  });

  it('uses the stored quote story when there is one', () => {
    const b = makeBinding({ seed: 6, count: 120, pictures: 0.1, quoteAt: 4 });
    const other = defined(Object.values(b.cards).find((c) => !c.quote));
    const pages = bindPages({ ...b, quoteStoryId: other.id }, gridOf(7, 6), { read: NONE });
    expect(quoteStoryOf(pages)).toBeNull();
  });

  it('sets a Spotlight at most once in a section', () => {
    const b = makeBinding({ seed: 3, count: 150 });
    const pages = contentPages(bindPages(b, gridOf(7, 6), { read: NONE }));
    for (const s of b.sections) expect(pages.filter((p) => p.sectionId === s.id && p.template === 'spotlight').length).toBeLessThanOrEqual(1);
  });
});

describe('bindPages: anchor', () => {
  it('starts a page with the anchor story, wherever it is', () => {
    const b = makeBinding({ seed: 8, count: 100 });
    for (const grid of [gridOf(7, 6), gridOf(4, 6), gridOf(2, 5, { phone: true })]) {
      const base = bindPages(b, grid, { read: NONE });
      const order = storyOrder(base);
      for (const id of order.filter((_, i) => i % 3 === 1)) {
        const pages = bindPages(b, grid, { read: NONE, anchor: id });
        expect(pageStarting(pages, id)).toBeGreaterThanOrEqual(0);
        expect([...storyOrder(pages)].sort()).toEqual([...order].sort());
      }
    }
  });

  it('keeps the anchor when the grid changes', () => {
    const b = makeBinding({ seed: 1, count: 90 });
    const wide = bindPages(b, gridOf(7, 6), { read: NONE });
    const anchor = defined(firstStoryOn(wide[Math.floor(wide.length / 2)]));
    const narrow = bindPages(b, gridOf(4, 6), { read: NONE, anchor });
    expect(pageStarting(narrow, anchor)).toBeGreaterThan(0);
    expect(pageOfStory(narrow, anchor)).toBeGreaterThanOrEqual(pageStarting(narrow, anchor));
  });

  it('ignores an anchor that is not in the edition or was read', () => {
    const b = makeBinding({ count: 60 });
    const grid = gridOf(6, 4);
    const base = bindPages(b, grid, { read: NONE });
    expect(bindPages(b, grid, { read: NONE, anchor: '999999' })).toEqual(base);
  });
});

describe('page cache', () => {
  const b = makeBinding({ seed: 2, count: 80 });
  const grid = gridOf(6, 4);
  const read = new Set<string>();

  it('stores a plan and gives the same pages from it', () => {
    const pages = bindPages(b, grid, { read });
    const cached = cachePages(b, grid, pages);
    expect(cached.pageCache[grid.key].v).toBe(BINDER_VERSION);
    expect(bindPages(cached, grid, { read })).toEqual(pages);
  });

  it('uses the stored plan, not a new choice', () => {
    // A plan made around an anchor differs from a fresh choice; once stored, it wins over that choice.
    const fresh = bindPages(b, grid, { read });
    const anchor = defined(storyOrder(fresh).find((id) => bindPages(b, grid, { read, anchor: id }).length !== fresh.length || JSON.stringify(bindPages(b, grid, { read, anchor: id })) !== JSON.stringify(fresh)));
    const pages = bindPages(b, grid, { read, anchor });
    expect(pages).not.toEqual(fresh);
    const cached = cachePages(b, grid, pages);
    expect(bindPages(cached, grid, { read })).toEqual(pages);
  });

  it('does not depend on what was read, and drops the plan when the version or the stories change', () => {
    const pages = bindPages(b, grid, { read });
    const cached = cachePages(b, grid, pages);
    const readSome = new Set([storyOrder(pages)[5]]);
    expect(bindPages(cached, grid, { read: readSome })).toEqual(bindPages(b, grid, { read: readSome }));
    expect(bindPages(cached, grid, { read: readSome }).slice(1, -1).map((p) => p.slots.map((s) => s.storyId))).toEqual(pages.slice(1, -1).map((p) => p.slots.map((s) => s.storyId)));
    expect(cached.pageCache[grid.key]).not.toHaveProperty('readKey');
    const old = { ...cached, pageCache: { [grid.key]: { ...cached.pageCache[grid.key], v: BINDER_VERSION - 1 } } };
    expect(bindPages({ ...old, seed: 5 }, grid, { read })).toEqual(bindPages({ ...b, seed: 5 }, grid, { read }));
    const broken = { ...cached, pageCache: { [grid.key]: { ...cached.pageCache[grid.key], pages: cached.pageCache[grid.key].pages.slice(1) } } };
    expect(bindPages(broken, grid, { read })).toEqual(pages);
  });

  it('is skipped when there is an anchor', () => {
    const pages = bindPages(b, grid, { read });
    const cached = cachePages(b, grid, pages);
    const anchor = storyOrder(pages)[7];
    expect(bindPages(cached, grid, { read, anchor })).toEqual(bindPages(b, grid, { read, anchor }));
  });

  it('keeps the last two grids', () => {
    const grids = [gridOf(7, 6), gridOf(6, 4), gridOf(4, 6)];
    let cur = b;
    for (const g of grids) cur = cachePages(cur, g, bindPages(cur, g, { read }));
    expect(Object.keys(cur.pageCache)).toEqual(['6x4', '4x6']);
  });
});

describe('helpers', () => {
  const b = makeBinding({ count: 70 });
  const grid = gridOf(7, 6);
  const pages = bindPages(b, grid, { read: NONE });

  it('storyOrder, pageOfStory and pageStarting agree', () => {
    const order = storyOrder(pages);
    for (const id of order) {
      const at = pageOfStory(pages, id);
      expect(at).toBeGreaterThanOrEqual(0);
      expect(pages[at].slots.some((s) => s.storyId === id)).toBe(true);
    }
    expect(pageOfStory(pages, '424242')).toBe(-1);
    expect(pageStarting(pages, '424242')).toBe(-1);
  });

  it('firstStoryOn is null on the end page', () => {
    expect(firstStoryOn(pages[pages.length - 1])).toBeNull();
  });

  it('sectionSummaries counts, names the best headline and points at the first page', () => {
    const sums = sectionSummaries(b, pages, NONE);
    expect(sums.map((s) => s.id)).toEqual(b.sections.map((s) => s.id));
    for (const s of sums) {
      const section = defined(b.sections.find((x) => x.id === s.id));
      expect(s.count).toBe(section.storyIds.length);
      expect(s.left).toBe(s.count);
      // The cover's lead is never a section's best headline.
      const lead = b.sections[0].storyIds[0];
      expect(s.bestTitle).toBe(b.cards[defined(section.storyIds.find((id) => id !== lead))].title);
      expect(s.bestTitle).not.toBe(b.cards[lead].title);
      if (s.pages > 0) expect(pages[s.firstPage].sectionId).toBe(s.id);
    }
    expect(sums[0].pages + sums.slice(1).reduce((n, s) => n + s.pages, 0)).toBe(contentPages(pages).length);
  });

  it('headlinesOf keeps read stories in order and never takes the cover lead', () => {
    const lead = b.sections[0].storyIds[0];
    const [top, second] = [b.sections[0], b.sections[1]];
    expect(headlinesOf(b, top, lead)).toEqual(top.storyIds.filter((id) => id !== lead).slice(0, 3).map((id) => b.cards[id].title));
    expect(headlinesOf(b, second, lead)).toEqual(second.storyIds.slice(0, 3).map((id) => b.cards[id].title));
    // Reading changes the summary's flags and nothing else: the titles, minutes and feeds stay.
    const read = new Set(second.storyIds.slice(0, 2));
    const before = defined(sectionSummaries(b, pages, NONE).find((s) => s.id === second.id));
    const after = defined(sectionSummaries(b, pages, read).find((s) => s.id === second.id));
    expect(after.headlines).toEqual(before.headlines);
    expect(after.headlinesRead).toEqual([true, true, false]);
    expect(after.minutes).toBe(before.minutes);
    expect(after.feeds).toEqual(before.feeds);
    expect(after.count).toBe(before.count);
    expect(after.left).toBe(before.count - 2);
  });

  it('sectionSummaries counts down what is left', () => {
    const first = b.sections[1];
    const read = new Set(first.storyIds.slice(0, 2));
    const sums = sectionSummaries(b, pages, read);
    const mine = defined(sums.find((s) => s.id === first.id));
    expect(mine.left).toBe(first.storyIds.length - 2);
    expect(mine.bestTitle).toBe(b.cards[first.storyIds[2]].title);
  });
});

describe('bindPages: no near-empty pages', () => {
  // Many shapes of edition (sizes, seeds, picture shares) on many grids: a section never ends on a one-story list.
  it('never sets a lone story as a one-item Briefing in a section with more than one story', () => {
    for (const count of [24, 41, 57, 80]) {
      for (const seed of [3, 7, 11, 19]) {
        for (const pictures of [0.2, 0.55, 0.9]) {
          const f = makeFixture({ count, seed, pictures });
          const b = bindFixture(f, NOW);
          for (const grid of GRIDS) {
            for (const p of contentPages(bindPages(b, grid, { read: NONE }))) {
              const stories = p.slots.filter((s) => s.storyId !== null).length;
              const sectionSize = b.sections.find((s) => s.id === p.sectionId)?.storyIds.length ?? 0;
              if (p.template === 'briefing' && sectionSize > 1) expect(stories, `${count}/${seed}/${pictures} ${grid.key} ${p.sectionId}`).toBeGreaterThan(1);
            }
          }
        }
      }
    }
  });
});

describe('bindPages: the shelf quote', () => {
  const shelfQuote = { bookId: '7', highlightId: '3', text: 'A long time ago the sea was a road and the lights along it were promises.', bookTitle: 'The Lamplit Coast', percentage: 0.62 };
  const shelfPages = (pages: EditionPage[]) => pages.filter((p) => p.slots.some((s) => s.shelf));

  it('spends the one Quote page on the highlight when no story has a quote', () => {
    const b = { ...makeBinding({ seed: 3, count: 120, pictures: 0.3, quoteAt: null }), shelfQuote };
    for (const grid of [gridOf(7, 6), gridOf(6, 4), gridOf(4, 6)]) {
      const pages = bindPages(b, grid, { read: NONE });
      const shelf = shelfPages(pages);
      expect(shelf).toHaveLength(1);
      expect(shelf[0].template).toBe('quote');
      expect(shelf[0].slots).toHaveLength(1);
      expect(shelf[0].slots[0]).toMatchObject({ storyId: null, role: 'quote', shelf: true });
      expect(shelf[0].band).toBe(false);
      expect([...storyOrder(pages)].sort()).toEqual([...allIds(b)].sort());
      expect(quoteStoryOf(pages)).toBeNull();
    }
  });

  it('is never the first page of a section, and never a second Quote page', () => {
    const b = { ...makeBinding({ seed: 4, count: 120, pictures: 0.3, quoteAt: 4 }), seed: 10, shelfQuote };
    const pages = bindPages(b, gridOf(7, 6), { read: NONE });
    expect(pages.filter((p) => p.template === 'quote').length).toBeLessThanOrEqual(1);
    for (const p of shelfPages(pages)) expect(p.sectionPage).toBeGreaterThan(1);
  });

  it('leaves the highlight out when the seed is odd and a story has a quote', () => {
    const b = { ...makeBinding({ seed: 4, count: 120, pictures: 0.3, quoteAt: 4 }), seed: 11, shelfQuote };
    expect(shelfPages(bindPages(b, gridOf(7, 6), { read: NONE }))).toHaveLength(0);
  });

  it('remembers the page in the cache, and drops the cache when the quote is gone', () => {
    const b = { ...makeBinding({ seed: 3, count: 120, quoteAt: null }), shelfQuote };
    const grid = gridOf(7, 6);
    const first = bindPages(b, grid, { read: NONE });
    const cached = cachePages(b, grid, first);
    expect(cached.pageCache[grid.key].pages.filter((p) => p.shelf)).toHaveLength(1);
    const flags = (pages: EditionPage[]) => pages.map((p) => p.slots.map((s) => s.shelf ?? false));
    expect(flags(bindPages(cached, grid, { read: NONE }))).toEqual(flags(first));
    const without = { ...cached, shelfQuote: undefined };
    expect(shelfPages(bindPages(without as EditionBinding, grid, { read: NONE }))).toHaveLength(0);
  });
});

/** Narrows a value the test has just arranged to exist; a miss fails the test with a clear message instead of a TypeError later. */
function defined<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value');
  return value;
}
