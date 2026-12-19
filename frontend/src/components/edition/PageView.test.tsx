import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { bindPages, sectionSummaries } from '@/lib/edition/binder';
import { gridOf } from '@/lib/edition/grid';
import { makeBinding } from '@/lib/edition/test-fixtures';
import { MORE_TILE_ID } from '@/lib/edition/templates';
import type { EditionPage, Grid } from '@/lib/edition/types';
import { PageView } from './PageView';

const GRIDS: [number, number][] = [[7, 6], [6, 4], [4, 6], [2, 5]];
const binding = makeBinding({ count: 80, pictures: 0.6 });
const NONE: ReadonlySet<string> = new Set();

function setup(cols: number, rows: number) {
  const grid = gridOf(cols, rows);
  const pages = bindPages(binding, grid, { read: NONE });
  const sections = sectionSummaries(binding, pages, NONE);
  return { grid, pages, sections };
}

interface Extra {
  read?: ReadonlySet<string>;
  showNumbers?: boolean;
  onOpen?: (id: string) => void;
  onJump?: (id: string) => void;
}

function view(page: EditionPage, grid: Grid, sections: ReturnType<typeof setup>['sections'], extra: Extra = {}) {
  return render(
    <PageView page={page} cards={binding.cards} grid={grid} sections={sections} readIds={extra.read ?? NONE} showNumbers={extra.showNumbers ?? false} onOpen={extra.onOpen ?? (() => {})} onJumpSection={extra.onJump ?? (() => {})} />,
  );
}

const span = (v: string) => defined(/(\d+) \/ span (\d+)/.exec(v)).slice(1).map(Number) as [number, number];

describe('PageView', () => {
  it('draws every slot of every page on every reference grid, inside the page box', () => {
    const seen = new Set<string>();
    for (const [cols, rows] of GRIDS) {
      const { grid, pages, sections } = setup(cols, rows);
      for (const page of pages.filter((p) => p.kind !== 'end')) {
        const { container, unmount } = view(page, grid, sections);
        const root = screen.getByTestId('edition-page');
        expect(root.getAttribute('data-grid')).toBe(grid.key);
        expect(root.getAttribute('data-template')).toBe(defined(page.template));
        expect(root.style.gridTemplateColumns).toContain(`repeat(${cols}`);
        const slots = container.querySelectorAll('[data-slot]');
        expect(slots).toHaveLength(page.slots.length);
        slots.forEach((el) => {
          const [c0, cs] = span((el as HTMLElement).style.gridColumn);
          const [r0, rs] = span((el as HTMLElement).style.gridRow);
          expect(c0 - 1 + cs).toBeLessThanOrEqual(cols);
          expect(r0 - 1 + rs).toBeLessThanOrEqual(rows);
        });
        seen.add(defined(page.template));
        unmount();
      }
    }
    expect([...seen]).toEqual(expect.arrayContaining(['cover', 'opener', 'lead3', 'briefing']));
  });

  it('draws a slim band over the first row of a small section', () => {
    for (const [cols, rows] of GRIDS) {
      const { grid, pages, sections } = setup(cols, rows);
      const page = pages.find((p) => p.band);
      if (!page) continue;
      const { container, unmount } = view(page, grid, sections);
      expect(container.querySelector('[data-band]')).not.toBeNull();
      expect(screen.getByTestId('edition-page').style.gridTemplateRows).toMatch(new RegExp(`^\\d+px repeat\\(${rows - 1},`));
      unmount();
    }
  });

  it('opens a story from its title once; any other button of the slot opens the same story once', () => {
    for (const [cols, rows] of GRIDS) {
      const { grid, pages, sections } = setup(cols, rows);
      for (const page of pages.filter((p) => p.kind === 'page')) {
        const onOpen = vi.fn();
        const { container, unmount } = view(page, grid, sections, { onOpen });
        container.querySelectorAll('[data-slot][data-story-id]').forEach((el) => {
          const id = el.getAttribute('data-story-id') ?? '';
          const hl = within(el as HTMLElement).getByRole('button', { name: binding.cards[id].title });
          onOpen.mockClear();
          fireEvent.click(hl);
          expect(onOpen).toHaveBeenCalledTimes(1);
          expect(onOpen).toHaveBeenCalledWith(id);
          for (const b of within(el as HTMLElement).queryAllByRole('button').filter((x) => x !== hl)) {
            onOpen.mockClear();
            fireEvent.click(b);
            expect(onOpen).toHaveBeenCalledTimes(1);
            expect(onOpen).toHaveBeenCalledWith(id);
          }
        });
        unmount();
      }
    }
  }, 30000);

  it('marks a read story and shows the 1-9 badges in focus order under data-keys', () => {
    const { grid, pages, sections } = setup(7, 6);
    const page = defined(pages.find((p) => p.template === 'lead3'));
    const first = defined(page.slots[0].storyId);
    const { container } = view(page, grid, sections, { read: new Set([first]), showNumbers: true });
    expect(screen.getByTestId('edition-page').getAttribute('data-keys')).toBe('true');
    expect(defined(container.querySelector(`[data-story-id="${first}"]`)).getAttribute('data-read')).toBe('true');
    const numbered = page.slots.filter((s) => s.n !== undefined);
    expect(container.querySelectorAll('.ed-num')).toHaveLength(numbered.length);
    for (const s of numbered) {
      const el = container.querySelector(`[data-story-id="${s.storyId}"]`) as HTMLElement;
      expect(el.getAttribute('data-n')).toBe(String(s.n));
      expect(within(el).getByText(String(s.n), { selector: '.ed-num' })).toBeTruthy();
    }
  });

  it('draws an Opener as a rule, "Section k of N", the name, one summary line and its stories as tiles; and a Briefing numbered 1..', () => {
    const { grid, pages, sections } = setup(7, 6);
    const opener = defined(pages.find((p) => p.template === 'opener'));
    const a = view(opener, grid, sections);
    const head = defined(a.container.querySelector('.ed-opener-head'));
    const at = sections.findIndex((s) => s.id === opener.sectionId);
    expect(head.querySelector('.ed-rule')).not.toBeNull();
    expect(head.textContent).toContain(`Section ${at + 1} of ${sections.length}`);
    expect(defined(head.querySelector('.ed-opener-name')).textContent).toBe(sections[at].title);
    expect(defined(head.querySelector('.ed-opener-line')).textContent).toMatch(/^\d+ stor(y|ies), about \d+ minutes?, from /);
    expect(a.container.querySelectorAll('.ed-story')).toHaveLength(opener.slots.filter((s) => s.storyId !== null).length);
    expect(a.container.querySelector('.ed-zero')).toBeNull();
    a.unmount();
    const briefing = defined(pages.find((p) => p.template === 'briefing'));
    const b = view(briefing, grid, sections);
    expect([...b.container.querySelectorAll('.ed-item-n')].map((n) => n.textContent)).toEqual(briefing.slots.map((s) => String(s.n)));
  });

  it('jumps to a section from a cover row and from the next-section pill', () => {
    const { grid, pages, sections } = setup(7, 6);
    const onJump = vi.fn();
    const cover = pages[0];
    const first = view(cover, grid, sections, { onJump });
    const row = defined(first.container.querySelector('.ed-row[data-section-id]:not(.ed-row-more)'));
    const id = defined(row.getAttribute('data-section-id'));
    expect(id).not.toBe(MORE_TILE_ID);
    fireEvent.click(row);
    expect(onJump).toHaveBeenCalledWith(id);
    first.unmount();
    const last = defined(pages.find((p) => p.next));
    view(last, grid, sections, { onJump });
    onJump.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /^Next:/ }));
    expect(onJump).toHaveBeenCalledWith(defined(last.next).sectionId);
  });

  it('draws the cover lead and the edition rows, whose headlines are never the lead', () => {
    const { grid, pages, sections } = setup(7, 6);
    const { container } = view(pages[0], grid, sections);
    expect(container.querySelector('.ed-cover-lead')).not.toBeNull();
    expect(container.textContent).toMatch(/In today.s edition/);
    const lead = binding.cards[defined(defined(pages[0].slots.find((s) => s.role === 'lead')).storyId)];
    const rows = [...container.querySelectorAll('.ed-row')].filter((r) => !r.classList.contains('ed-row-more'));
    expect(rows.length).toBeGreaterThan(1);
    for (const r of rows) {
      expect(r.querySelector('.ed-dot')).not.toBeNull();
      expect(r.querySelector('.ed-row-hl')?.textContent).not.toBe(lead.title);
    }
  });

  it('keeps every section on the cover once its stories are read, dimming the read headlines', () => {
    const { grid, pages } = setup(7, 6);
    const everything = new Set(Object.keys(binding.cards));
    const unread = sectionSummaries(binding, pages, NONE);
    const sections = sectionSummaries(binding, pages, everything);
    expect(sections.map((s) => s.id)).toEqual(unread.map((s) => s.id));
    const { container } = view(pages[0], grid, sections, { read: everything });
    const rows = [...container.querySelectorAll('.ed-row:not(.ed-row-more)')];
    const more = Number(defined(/\d+/.exec(container.querySelector('.ed-row-more')?.textContent ?? '0'))[0]);
    expect(rows.length + more).toBe(sections.length);
    const lines = container.querySelectorAll('.ed-row-hl');
    expect(lines.length).toBeGreaterThan(0);
    lines.forEach((l) => expect(l.getAttribute('data-read')).toBe('true'));
    // The row count is the section's stories, the heading counts the whole edition.
    expect(defined(rows[0].querySelector('.ed-row-count')).textContent).toBe(String(sections[0].count));
    expect(defined(container.querySelector('.ed-edition-head span')).textContent).toContain(`${sections.reduce((n, s) => n + s.count, 0)} stories`);
  });

  it('ends a crowded cover list with "N more sections", which jumps to the section menu', () => {
    const { grid, pages, sections } = setup(4, 3);
    const many = Array.from({ length: 12 }, (_, i) => ({ ...sections[i % sections.length], id: `x${i}`, title: `Section ${i}`, left: 3 }));
    const onJump = vi.fn();
    const { container } = view(pages[0], grid, many, { onJump });
    const more = defined(container.querySelector('.ed-row-more'));
    expect(more.textContent).toMatch(/^\d+ more sections$/);
    expect(container.querySelectorAll('.ed-row:not(.ed-row-more)').length + Number(defined(/\d+/.exec(defined(more.textContent)))[0])).toBe(12);
    fireEvent.click(more);
    expect(onJump).toHaveBeenCalledWith(MORE_TILE_ID);
  });

  it('keeps a read story in its place with a Read chip', () => {
    const { grid, pages, sections } = setup(7, 6);
    const page = defined(pages.find((p) => p.template === 'lead3'));
    const id = defined(page.slots[0].storyId);
    const { container } = view(page, grid, sections, { read: new Set([id]) });
    const tile = defined(container.querySelector(`[data-story-id="${id}"]`));
    expect(tile.getAttribute('data-read')).toBe('true');
    expect(defined(tile.querySelector('.ed-read')).textContent).toBe('Read');
  });

  it('draws no picture box for stories without a picture', () => {
    const plain = { ...binding, cards: Object.fromEntries(Object.entries(binding.cards).map(([k, c]) => [k, { ...c, picture: null, strongPicture: false }])) };
    const grid = gridOf(6, 4);
    const pages = bindPages(plain, grid, { read: NONE });
    const sections = sectionSummaries(plain, pages, NONE);
    for (const page of pages.filter((p) => p.kind !== 'end')) {
      const { container, unmount } = render(<PageView page={page} cards={plain.cards} grid={grid} sections={sections} readIds={NONE} showNumbers={false} onOpen={() => {}} onJumpSection={() => {}} />);
      expect(container.querySelector('.ed-pic')).toBeNull();
      unmount();
    }
  });
});

/** Narrows a value the test has just arranged to exist; a miss fails the test with a clear message instead of a TypeError later. */
function defined<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value');
  return value;
}
