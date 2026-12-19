import { describe, expect, it } from 'vitest';
import { pageLabel, sectionTicks } from './section-ticks';

describe('sectionTicks', () => {
  it('puts a heading on the page it sits in and maps it like the fill bar', () => {
    const ticks = sectionTicks(
      [{ title: 'One', left: 10 }, { title: 'Two', left: 1000 }, { title: 'Three', left: 2400 }],
      500,
      6,
    );
    expect(ticks.map((t) => t.page)).toEqual([0, 2, 4]);
    expect(ticks.map((t) => t.fraction)).toEqual([0, 2 / 5, 4 / 5]);
  });

  it('keeps a heading that starts a page on that page despite rounding', () => {
    expect(sectionTicks([{ title: 'A', left: 998.6 }], 500, 4)[0].page).toBe(2);
  });

  it('clamps to the last page, skips empty titles, and handles one page', () => {
    expect(sectionTicks([{ title: 'A', left: 9000 }, { title: '  ', left: 10 }], 500, 3)).toEqual([{ page: 2, fraction: 1, title: 'A' }]);
    expect(sectionTicks([{ title: 'A', left: 10 }], 500, 1)).toEqual([{ page: 0, fraction: 0, title: 'A' }]);
    expect(sectionTicks([{ title: 'A', left: 10 }], 0, 3)).toEqual([]);
  });
});

describe('pageLabel', () => {
  it('reads Page N of M in one column', () => {
    expect(pageLabel(0, 7, 1)).toBe('Page 1 of 7');
    expect(pageLabel(6, 7, 1)).toBe('Page 7 of 7');
  });
  it('counts columns in pairs in two', () => {
    expect(pageLabel(2, 12, 2)).toBe('Pages 5–6 of 12');
    expect(pageLabel(0, 12, 2)).toBe('Pages 1–2 of 12');
  });
  it('reads a lone last column as a page', () => {
    expect(pageLabel(6, 13, 2)).toBe('Page 13 of 13');
  });
});
