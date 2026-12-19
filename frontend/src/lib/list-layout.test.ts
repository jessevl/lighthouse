import { describe, expect, it } from 'vitest';
import { GROUP_HEADER_HEIGHT, excerptLines, layoutList, paneRowHeight, rowHeight, scrollToReveal, visibleRange } from './list-layout';

describe('row heights', () => {
  it('is 80 comfortable and 54 compact on the desktop, 74 and 60 on the phone', () => {
    expect(rowHeight('comfortable', false)).toBe(80);
    expect(rowHeight('compact', false)).toBe(54);
    expect(rowHeight('comfortable', true)).toBe(74);
    expect(rowHeight('compact', true)).toBe(60);
  });

  it('makes the pane rows follow the density', () => {
    expect(paneRowHeight('comfortable')).toBe(32);
    expect(paneRowHeight('compact')).toBe(28);
    expect(paneRowHeight('roomy')).toBe(34);
  });

  it('gives roomy rows 96 px, 90 on the phone', () => {
    expect(rowHeight('roomy', false)).toBe(96);
    expect(rowHeight('roomy', true)).toBe(90);
  });

  it('sets the card excerpt lines per density', () => {
    expect([excerptLines('compact'), excerptLines('comfortable'), excerptLines('roomy')]).toEqual([2, 3, 5]);
  });
});

const make = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: String(from + i) }));

describe('layoutList', () => {
  const model = layoutList([{ key: 'a', label: 'A', items: make(3) }, { key: 'b', items: make(2, 10) }, { key: 'c', label: 'C', items: [] }], 80);

  it('adds a header per labelled, non-empty group', () => {
    expect(model.items.map((i) => i.kind)).toEqual(['header', 'row', 'row', 'row', 'row', 'row']);
  });

  it('stacks offsets and marks the ends of each group', () => {
    expect(model.items[1].top).toBe(GROUP_HEADER_HEIGHT);
    expect(model.items[2].top).toBe(GROUP_HEADER_HEIGHT + 80);
    expect(model.height).toBe(GROUP_HEADER_HEIGHT + 5 * 80);
    const rows = model.items.filter((i) => i.kind === 'row') as Array<{ first: boolean; last: boolean }>;
    expect(rows.map((r) => [r.first, r.last])).toEqual([[true, false], [false, false], [false, true], [true, false], [false, true]]);
  });
});

describe('visibleRange', () => {
  const model = layoutList([{ key: 'all', items: make(1000) }], 80);

  it('renders a small window of a long list', () => {
    const [start, end] = visibleRange(model, 8000, 800, 400);
    expect(start).toBe(95);
    expect(end - start).toBeLessThan(25);
  });

  it('starts at 0 at the top and is empty for an empty list', () => {
    expect(visibleRange(model, 0, 800, 0)[0]).toBe(0);
    expect(visibleRange(layoutList<{ id: string }>([], 80), 0, 800)).toEqual([0, 0]);
  });
});

describe('scrollToReveal', () => {
  it('scrolls only when the item is out of view', () => {
    expect(scrollToReveal({ top: 300, height: 80 }, 200, 600)).toBeNull();
    expect(scrollToReveal({ top: 100, height: 80 }, 200, 600)).toBe(92);
    expect(scrollToReveal({ top: 760, height: 80 }, 200, 600)).toBe(248);
  });
});
