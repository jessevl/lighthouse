/**
 * @file book-search.ts
 * @description The pure rules of searching inside a book: the query as typed, whitespace-collapsed text with a map back to the
 * text nodes it came from (so a match becomes a DOM range, and the range a CFI), case-insensitive matching, and the snippet
 * around a match (before, the match, after) that the results list shows with the match marked.
 * Used by: components/books/useBookSearch (the reader's search panel).
 */

/** Shortest query that searches: one letter would list most of the book. */
export const MIN_QUERY = 2;
/** Most hits kept for a book; the list says so when a book has more. */
export const MAX_HITS = 500;

/** The query with its whitespace collapsed, or '' when it is too short to search. */
export function normalizeQuery(raw: string): string {
  const q = raw.replace(/\s+/g, ' ').trim();
  return q.length >= MIN_QUERY ? q : '';
}

/** A section's text with whitespace collapsed to single spaces, and for each character where it came from. */
export interface TextIndex {
  text: string;
  /** For character i of `text`: the chunk (text node) it is in. */
  chunk: Int32Array;
  /** For character i of `text`: its offset inside that chunk. */
  offset: Int32Array;
}

/** Joins the text nodes' contents into one searchable string; a run of whitespace (inside or across nodes) becomes one space. */
export function buildIndex(chunks: readonly string[]): TextIndex {
  let size = 0;
  for (const c of chunks) size += c.length;
  const chunk = new Int32Array(size);
  const offset = new Int32Array(size);
  let text = '';
  let n = 0;
  let lastSpace = true; // no leading space
  chunks.forEach((c, ci) => {
    for (let i = 0; i < c.length; i++) {
      const ch = c[i];
      if (/\s/.test(ch)) {
        if (lastSpace) continue;
        lastSpace = true;
        text += ' ';
      } else {
        lastSpace = false;
        text += ch;
      }
      chunk[n] = ci;
      offset[n] = i;
      n++;
    }
  });
  return { text, chunk: chunk.subarray(0, n), offset: offset.subarray(0, n) };
}

/** Start positions of every non-overlapping, case-insensitive match of `query` in `text` (at most `limit`). */
export function findMatches(text: string, query: string, limit = Infinity): number[] {
  const q = query.toLowerCase();
  if (!q) return [];
  const hay = text.toLowerCase();
  // A lower-cased text that changed length would shift every position; such a chapter is searched as-is.
  const source = hay.length === text.length ? hay : text;
  const found: number[] = [];
  let at = source.indexOf(q);
  while (at !== -1 && found.length < limit) {
    found.push(at);
    at = source.indexOf(q, at + q.length);
  }
  return found;
}

export interface Snippet {
  before: string;
  match: string;
  after: string;
}

/** About `radius` characters either side of the match, cut at word edges, with an ellipsis where the text goes on. */
export function snippetAround(text: string, start: number, length: number, radius = 44): Snippet {
  const end = start + length;
  let from = Math.max(0, start - radius);
  let to = Math.min(text.length, end + radius);
  if (from > 0) {
    const space = text.indexOf(' ', from);
    if (space !== -1 && space < start) from = space + 1;
  }
  if (to < text.length) {
    const space = text.lastIndexOf(' ', to);
    if (space > end) to = space;
  }
  return {
    before: (from > 0 ? '…' : '') + text.slice(from, start),
    match: text.slice(start, end),
    after: text.slice(end, to) + (to < text.length ? '…' : ''),
  };
}

/** A snippet as plain words, for a bookmark that has no match to mark: the first `max` characters from `start`, cut at a word. */
export function plainSnippet(text: string, start = 0, max = 140): string {
  const slice = text.slice(start).trim();
  if (slice.length <= max) return slice;
  const cut = slice.lastIndexOf(' ', max);
  return slice.slice(0, cut > max / 2 ? cut : max).trim() + '…';
}
