/**
 * @file search-filters.ts
 * @description The filters of the search palette and of saved views, as typed tokens: `feed:verge`, `in:Dev` (a folder; `in:later` is Read later), `is:unread`, `after:7d`. Pure: it splits the typed text into the words to search and the filters, resolves names against the followed feeds and folders (a part of the name is enough; quote a name with spaces), writes a chip's change back into the text, and turns the filters into entries query parameters. The text is the one source of truth, so a saved view stores the string and opens exactly what was searched.
 * Used by: SearchModal, useSearchData, the views store (a view's list), the Feeds pane (a view's unread count).
 */
import type { Category, EntryQueryParams, Feed } from '@/types/api';

export type FilterKey = 'feed' | 'in' | 'is' | 'after';

export interface ParsedSearch {
  /** The words to search, tokens removed. */
  text: string;
  unread: boolean;
  later: boolean;
  /** The window in hours, from after:24h, after:7d, after:2w, after:1m. */
  afterHours: number | null;
  /** What was typed after feed: and in:, and what it resolved to ('' when no feed or folder matches). */
  feedWord: string | null;
  feedId: string;
  folderWord: string | null;
  folderId: string;
}

const TOKEN = /(^|\s)(feed|in|is|after):("([^"]*)"|\S*)/gi;

/** Hours in an `after:` value ("24h", "7d", "2w", "1m" for 30 days), or null. */
export function afterHours(value: string): number | null {
  const m = /^(\d{1,3})([hdwm])$/i.exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (n <= 0) return null;
  return n * { h: 1, d: 24, w: 168, m: 720 }[m[2].toLowerCase() as 'h' | 'd' | 'w' | 'm'];
}

const norm = (s: string) => s.toLowerCase();

function findByName<T>(items: T[], name: (t: T) => string, word: string): T | undefined {
  const w = norm(word);
  if (!w) return undefined;
  return items.find((i) => norm(name(i)) === w) ?? items.find((i) => norm(name(i)).includes(w));
}

/** Splits typed text into words and filters, resolving feed and folder names. */
export function parseSearch(raw: string, feeds: readonly Feed[] = [], folders: readonly Category[] = []): ParsedSearch {
  const out: ParsedSearch = { text: '', unread: false, later: false, afterHours: null, feedWord: null, feedId: '', folderWord: null, folderId: '' };
  const text = raw.replace(TOKEN, (whole: string, lead: string, key: string, value: string, quoted: string | undefined) => {
    const v = (quoted ?? value).trim();
    switch (key.toLowerCase()) {
      case 'is':
        if (norm(v) === 'unread') out.unread = true;
        else if (['later', 'saved', 'readlater'].includes(norm(v))) out.later = true;
        else return whole;
        break;
      case 'after': {
        const h = afterHours(v);
        if (h === null) return whole;
        out.afterHours = h;
        break;
      }
      case 'feed':
        out.feedWord = v;
        out.feedId = findByName(feeds as Feed[], (f) => f.title, v)?.id ?? '';
        break;
      case 'in':
        if (['later', 'saved', 'readlater'].includes(norm(v))) out.later = true;
        else {
          out.folderWord = v;
          out.folderId = findByName(folders as Category[], (c) => c.title, v)?.id ?? '';
        }
        break;
    }
    return lead;
  });
  out.text = text.replace(/\s+/g, ' ').trim();
  return out;
}

/** True when any filter (not the words) is set. */
export function hasFilters(p: ParsedSearch): boolean {
  return p.unread || p.later || p.afterHours !== null || p.feedWord !== null || p.folderWord !== null;
}

/** A feed or folder named but not found: the list is empty rather than unfiltered. */
export const NO_MATCH_ID = 'none';

/** The entries query parameters of the filters (not the words; the caller sends those as `search`). */
export function filterParams(p: ParsedSearch, now = Date.now()): Partial<EntryQueryParams> {
  const params: Partial<EntryQueryParams> = {};
  if (p.unread) params.status = 'unread';
  if (p.later) params.starred = true;
  if (p.afterHours !== null) params.after = Math.floor(now / 1000 - p.afterHours * 3600);
  if (p.feedWord !== null) params.feed_id = p.feedId || NO_MATCH_ID;
  if (p.folderWord !== null) params.category_id = p.folderId || NO_MATCH_ID;
  return params;
}

const quote = (v: string) => (/\s/.test(v) ? `"${v}"` : v);

/** The text with every token of `key` removed and, when `value` is given, one `key:value` token put first. */
export function setToken(raw: string, key: FilterKey, value: string | null, match: (v: string) => boolean = () => true): string {
  const rest = raw
    .replace(TOKEN, (whole: string, lead: string, k: string, v: string, q: string | undefined) =>
      k.toLowerCase() === key && match((q ?? v).trim()) ? lead : whole)
    .replace(/\s+/g, ' ')
    .trim();
  if (value === null) return rest;
  return `${key}:${quote(value)}${rest ? ` ${rest}` : ''}`;
}

/** Toggles is:unread. */
export const withUnread = (raw: string, on: boolean) => setToken(raw, 'is', on ? 'unread' : null, (v) => norm(v) === 'unread');
/** Toggles in:later (Read later). */
export const withLater = (raw: string, on: boolean) => setToken(raw, 'in', on ? 'later' : null, (v) => ['later', 'saved', 'readlater'].includes(norm(v)));

export const DATE_CHOICES: ReadonlyArray<{ id: string; label: string; token: string | null }> = [
  { id: 'any', label: 'Any time', token: null },
  { id: '24h', label: '24 hours', token: '24h' },
  { id: 'week', label: 'Week', token: '7d' },
  { id: 'month', label: 'Month', token: '1m' },
];

/** Sets the after: token to a choice's value (null clears it). */
export const withAfter = (raw: string, token: string | null) => setToken(raw, 'after', token);
export const withFeed = (raw: string, title: string | null) => setToken(raw, 'feed', title);
export const withFolder = (raw: string, title: string | null) => setToken(raw, 'in', title, (v) => !['later', 'saved', 'readlater'].includes(norm(v)));

/** A starting name for a view with no words: "Unread, last week" style, from its filters. */
export function suggestViewName(p: ParsedSearch): string {
  const parts: string[] = [];
  if (p.unread) parts.push('Unread');
  if (p.later) parts.push('Read later');
  if (p.feedWord) parts.push(p.feedWord);
  if (p.folderWord) parts.push(p.folderWord);
  const after = DATE_CHOICES.find((c) => c.token && afterHours(c.token) === p.afterHours);
  if (after) parts.push(after.label.toLowerCase());
  return parts.join(', ') || 'My view';
}
