/**
 * @file search-query.ts
 * @description What the search palette sends and shows. `toFtsQuery` turns what a person typed into a safe SQLite FTS5 query: the API passes `?search=` straight to MATCH, where a bare hyphen, colon or quote is a syntax error that comes back as zero results.
 * The rest finds the words to highlight, splits a text around them (the palette builds text nodes and `<mark>`s from the pieces, never HTML), cuts a snippet around the first match and reads a URL out of the query.
 * Used by: components/search/SearchModal.
 */

/** Characters that make a token a word FTS5 can prefix-match. */
const WORD = /^[\p{L}\p{N}]+$/u;

/** The typed words: split on whitespace, empties dropped, NUL removed. */
export function queryTokens(input: string): string[] {
  return input
    .replace(/\0/g, '')
    .split(/\s+/)
    .filter((t) => t.length > 0);
}

/**
 * A safe FTS5 query: every word becomes a double-quoted string (an inner quote is doubled), joined by spaces, which FTS5 reads as AND.
 * The last word also matches as a prefix while it is still being typed: plain words of two letters or more, and only when the text does not end in a space.
 * `solid state` gives `"solid" "state"*`; `risc-v` gives `"risc-v"`; `say "hi"` gives `"say" """hi"""`.
 */
export function toFtsQuery(input: string): string {
  const tokens = queryTokens(input);
  if (tokens.length === 0) return '';
  const endsTyping = !/\s$/.test(input);
  return tokens
    .map((token, i) => {
      const quoted = `"${token.replace(/"/g, '""')}"`;
      const last = i === tokens.length - 1;
      return last && endsTyping && token.length >= 2 && WORD.test(token) ? `${quoted}*` : quoted;
    })
    .join(' ');
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The strings to mark in a text: each typed word as it is, plus its parts around hyphens and punctuation, longest first, lower-cased and unique. */
export function highlightTerms(input: string): string[] {
  const out = new Set<string>();
  for (const token of queryTokens(input)) {
    const clean = token.replace(/^"+|"+$/g, '');
    if (clean.length > 0) out.add(clean.toLowerCase());
    for (const part of clean.split(/[^\p{L}\p{N}]+/u)) {
      if (part.length >= 2) out.add(part.toLowerCase());
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}

export interface TextPiece {
  text: string;
  match: boolean;
}

/** Cuts `text` into pieces, the ones that equal a term (any case) flagged. Joined, the pieces are the text again. */
export function splitHighlight(text: string, terms: string[]): TextPiece[] {
  const usable = terms.filter((t) => t.length > 0);
  if (text.length === 0) return [];
  if (usable.length === 0) return [{ text, match: false }];
  const re = new RegExp(`(${usable.map(escapeRegExp).join('|')})`, 'gi');
  const pieces: TextPiece[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    if (m[0].length === 0) continue;
    if (at > last) pieces.push({ text: text.slice(last, at), match: false });
    pieces.push({ text: m[0], match: true });
    last = at + m[0].length;
  }
  if (last < text.length) pieces.push({ text: text.slice(last), match: false });
  return pieces;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** The words of an HTML string, as plain text. The result is only ever shown as text. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code: string) => {
      if (code[0] === '#') {
        const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
      }
      return ENTITIES[code.toLowerCase()] ?? whole;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** About `max` characters of `text` around the first term it holds (the start of the text when none), cut at word edges with an ellipsis where it was cut. */
export function snippetAround(text: string, terms: string[], max = 170): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const lower = flat.toLowerCase();
  let at = -1;
  for (const term of terms) {
    const i = term ? lower.indexOf(term) : -1;
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  let start = at < 0 ? 0 : Math.max(0, at - Math.floor(max / 3));
  let end = Math.min(flat.length, start + max);
  if (start > 0) {
    const space = flat.indexOf(' ', start);
    if (space >= 0 && space < at) start = space + 1;
  }
  if (end < flat.length) {
    const space = flat.lastIndexOf(' ', end);
    if (space > start + max / 2) end = space;
  }
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
}

/** The host when the query reads as a web address (no spaces, a dot, optional scheme and path); else null. */
export function urlFromQuery(input: string): { host: string; url: string } | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname)) return null;
    if (!/[a-z]{2,}$/i.test(u.hostname)) return null;
    return { host: u.hostname.replace(/^www\./, ''), url: u.toString() };
  } catch {
    return null;
  }
}
