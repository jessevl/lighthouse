import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ARTICLE_TYPOGRAPHY,
  normalizeArticleTypographySettings,
  normalizeTypographySettings,
  pageWidthFor,
  resolveColumns,
} from './typography';

describe('resolveColumns', () => {
  it.each([
    ['auto', 600, 1], ['auto', 679, 1], ['auto', 680, 1], ['auto', 919, 1], ['auto', 920, 2], ['auto', 1392, 2], ['auto', 0, 1],
    [2, 600, 1], [2, 679, 1], [2, 680, 2], [2, 919, 2], [2, 920, 2], [2, 1392, 2],
    [1, 600, 1], [1, 679, 1], [1, 680, 1], [1, 919, 1], [1, 920, 1], [1, 1392, 1],
  ] as const)('%s at %i px is %i', (choice, room, expected) => {
    expect(resolveColumns(choice, room)).toBe(expected);
  });
});

describe('pageWidthFor', () => {
  it('caps one column at the reading width and two at both plus the gap', () => {
    expect(pageWidthFor(1, 1392, 680)).toBe(680);
    expect(pageWidthFor(2, 1392, 680)).toBe(1392);
    expect(pageWidthFor(2, 1000, 680)).toBe(1000);
    expect(pageWidthFor(2, 1600, 680)).toBe(1400);
    expect(pageWidthFor(1, 500, 680)).toBe(500);
  });
});

describe('typography normalising', () => {
  it('keeps the column choice instead of forcing one under scroll', () => {
    expect(normalizeTypographySettings({ columnCount: 2 }).columnCount).toBe(2);
    expect(normalizeArticleTypographySettings({ columnCount: 'auto' }).columnCount).toBe('auto');
    expect(normalizeArticleTypographySettings({ columnCount: 1 }).columnCount).toBe(1);
  });

  it('defaults articles to auto and drops a stored readingMode', () => {
    expect(DEFAULT_ARTICLE_TYPOGRAPHY.columnCount).toBe('auto');
    expect(normalizeArticleTypographySettings({ readingMode: 'paginated' } as never)).not.toHaveProperty('readingMode');
  });
});
