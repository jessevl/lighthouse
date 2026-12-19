import { describe, expect, it } from 'vitest';
import type { BookHighlight } from '@/types/api';
import { bookMarkdown, exportFileName, highlightsMarkdown } from './highlights-markdown';

const hl = (id: string, text: string, extra: Partial<BookHighlight> = {}): BookHighlight => ({
  id, book_id: '1', cfi_range: 'c', text, note: '', color: 'yellow', chapter: '', created_at: `2026-01-0${id}T10:00:00Z`, ...extra,
});

describe('bookMarkdown', () => {
  it('writes title, author, a blockquote with chapter and note', () => {
    const md = bookMarkdown({ title: 'Moby-Dick', author: 'Herman Melville', highlights: [hl('1', 'Call me Ishmael.', { chapter: 'Loomings', note: 'The first line' })] });
    expect(md).toBe('## Moby-Dick\n\n*Herman Melville*\n\n> Call me Ishmael.\n\nChapter: Loomings\n\nNote: The first line');
  });
  it('orders oldest first and omits what is empty', () => {
    const md = bookMarkdown({ title: 'B', author: '', highlights: [hl('2', 'second'), hl('1', 'first')] });
    expect(md).toBe('## B\n\n> first\n\n> second');
  });
  it('keeps every line of a multi-line highlight in the quote', () => {
    expect(bookMarkdown({ title: 'B', author: '', highlights: [hl('1', 'one\n\ntwo')] })).toContain('> one\n>\n> two');
  });
});

describe('highlightsMarkdown', () => {
  it('skips books without highlights, and is empty when none have any', () => {
    expect(highlightsMarkdown([{ title: 'A', author: '', highlights: [] }])).toBe('');
    const md = highlightsMarkdown([{ title: 'A', author: '', highlights: [] }, { title: 'B', author: 'X', highlights: [hl('1', 'q')] }]);
    expect(md.startsWith('# Highlights\n\n## B')).toBe(true);
    expect(md).not.toContain('## A');
  });
});

describe('exportFileName', () => {
  it('slugs the title', () => {
    expect(exportFileName('Moby-Dick; or, The Whale')).toBe('moby-dick-or-the-whale.md');
    expect(exportFileName()).toBe('highlights.md');
    expect(exportFileName('???')).toBe('highlights.md');
  });
});

describe('a feed with stories', () => {
  it('writes the link, and the story each quote came from', () => {
    const md = bookMarkdown({
      title: 'The Verge',
      author: '',
      link: 'https://theverge.com',
      highlights: [{ text: 'A quote', note: 'Why', created_at: '2026-01-01T00:00:00Z', from: { title: 'Phones [again]', url: 'https://theverge.com/a', author: 'Ann' } }],
    });
    expect(md).toBe('## The Verge\n\n<https://theverge.com>\n\n> A quote\n\nFrom: [Phones \\[again\\]](https://theverge.com/a) by Ann\n\nNote: Why');
  });
});
