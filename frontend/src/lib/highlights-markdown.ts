/**
 * @file highlights-markdown.ts
 * @description Turns highlights into Markdown for export: per source (a book, or a feed) a heading with the author, a link when there is one, then each highlight as a blockquote with its chapter, the story it came from (title, author and link) and its note under it. Pure; the Commonplace downloads what it returns.
 * Used by: components/commonplace/CommonplaceView.
 */
/** What an exported highlight needs; book highlights and story highlights both fit. */
export interface ExportHighlight {
  text: string;
  note: string;
  chapter?: string;
  created_at: string;
  /** The story a highlight came from, when its group is a feed. */
  from?: { title: string; url?: string; author?: string };
}

export interface ExportGroup {
  title: string;
  author: string;
  /** A link of the source (a feed's site), written under the heading. */
  link?: string;
  highlights: readonly ExportHighlight[];
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

function quote(text: string): string {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => `> ${l}`)
    .join('\n>\n');
}

/** One source's section. Oldest highlight first, so the quotes read in the order they were kept. */
export function bookMarkdown(group: ExportGroup): string {
  const lines = [`## ${oneLine(group.title) || 'Untitled'}`];
  if (group.author.trim()) lines.push('', `*${oneLine(group.author)}*`);
  if (group.link?.trim()) lines.push('', `<${group.link.trim()}>`);
  const ordered = [...group.highlights].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  for (const h of ordered) {
    lines.push('', quote(h.text));
    if (h.chapter?.trim()) lines.push('', `Chapter: ${oneLine(h.chapter)}`);
    if (h.from?.title.trim()) {
      const title = oneLine(h.from.title).replace(/([[\]])/g, '\\$1');
      const link = h.from.url ? `[${title}](${h.from.url})` : title;
      lines.push('', `From: ${link}${h.from.author?.trim() ? ` by ${oneLine(h.from.author)}` : ''}`);
    }
    if (h.note.trim()) lines.push('', `Note: ${h.note.trim().replace(/\r?\n/g, '\n  ')}`);
  }
  return lines.join('\n');
}

/** The whole export: a title, then each source that has highlights. '' when there are none. */
export function highlightsMarkdown(groups: readonly ExportGroup[], heading = 'Highlights'): string {
  const withHighlights = groups.filter((g) => g.highlights.length > 0);
  if (withHighlights.length === 0) return '';
  return [`# ${heading}`, ...withHighlights.map(bookMarkdown)].join('\n\n') + '\n';
}

/** A file name for the export: the book's title, or "highlights" for the whole library. */
export function exportFileName(title?: string): string {
  const base = (title ?? 'highlights').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `${base || 'highlights'}.md`;
}
