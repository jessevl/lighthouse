import { describe, expect, it } from 'vitest';
import { chapterIndexForSpine, chapterTicks, currentChapterIndex, type ChapterStart } from './epubChapters';

const ch = (spineIndex: number, start: number | null, page: number | null = null): ChapterStart => ({ spineIndex, start, page });
const chapters = [ch(0, 0), ch(1, 0.1), ch(2, 0.35), ch(3, 0.7)];
const labels = ['One', 'Two', 'Three', 'Four'];

describe('currentChapterIndex', () => {
  it('is the last chapter starting at or before the position', () => {
    expect(currentChapterIndex(chapters, labels, 0, '')).toBe(0);
    expect(currentChapterIndex(chapters, labels, 0.35, '')).toBe(2);
    expect(currentChapterIndex(chapters, labels, 0.9, '')).toBe(3);
  });
  it('falls back to the label while no start is known', () => {
    const unknown = [ch(0, null), ch(1, null)];
    expect(currentChapterIndex(unknown, ['A', 'B'], 0.4, 'B')).toBe(1);
    expect(currentChapterIndex(unknown, ['A', 'B'], 0.4, 'nope')).toBe(-1);
  });
});

describe('chapterTicks', () => {
  it('skips the first chapter and anything at the very end, and keeps order', () => {
    expect(chapterTicks(chapters)).toEqual([0.1, 0.35, 0.7]);
    expect(chapterTicks([ch(0, 0), ch(1, 1), ch(2, null)])).toEqual([]);
  });
  it('drops duplicates', () => {
    expect(chapterTicks([ch(0, 0.2), ch(1, 0.2), ch(2, 0.5)])).toEqual([0.2, 0.5]);
  });
});

describe('chapterIndexForSpine', () => {
  it('finds the chapter a spine position falls in', () => {
    const spine = [ch(0, 0), ch(2, 0.2), ch(5, 0.6)];
    expect(chapterIndexForSpine(spine, 0)).toBe(0);
    expect(chapterIndexForSpine(spine, 1)).toBe(0);
    expect(chapterIndexForSpine(spine, 2)).toBe(1);
    expect(chapterIndexForSpine(spine, 9)).toBe(2);
  });
  it('is -1 before the first chapter and ignores chapters it could not place', () => {
    expect(chapterIndexForSpine([ch(3, 0.3), ch(-1, null)], 1)).toBe(-1);
  });
});
