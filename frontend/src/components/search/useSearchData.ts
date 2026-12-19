/**
 * @file useSearchData.ts
 * @description What the palette asks the server, and when. Stories, episodes, videos and books are searched together (their counts feed the scope tabs; episodes are the entries of shows, videos those of channels); a typed web address is looked into for feeds. Each run is debounced and carries an AbortController, so a slow answer to an older query is cancelled and can never replace a newer one.
 * The text goes to the entries search as a quoted FTS5 query (lib/search-query.ts).
 * Used by: SearchModal.
 */
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { toFtsQuery, urlFromQuery } from '@/lib/search-query';
import { filterParams, hasFilters, type ParsedSearch } from '@/lib/search-filters';
import type { Book, Entry } from '@/types/api';

const DEBOUNCE_MS = 200;
const DISCOVER_DEBOUNCE_MS = 450;
const STORY_LIMIT = 30;
const OTHER_LIMIT = 20;
const MEDIA_LIMIT = 20;

export interface SearchData {
  stories: Entry[];
  storiesTotal: number;
  episodes: Entry[];
  episodesTotal: number;
  videos: Entry[];
  videosTotal: number;
  books: Book[];
  booksTotal: number;
}

export const NO_RESULTS: SearchData = { stories: [], storiesTotal: 0, episodes: [], episodesTotal: 0, videos: [], videosTotal: 0, books: [], booksTotal: 0 };

interface Options {
  enabled: boolean;
  /** The words, tokens taken out (lib/search-filters). */
  text: string;
  /** The typed filters; they narrow stories (and, for unread and date, the other kinds). */
  parsed: ParsedSearch;
}

export function useSearchData({ enabled, text: query, parsed }: Options) {
  // A stable key for the effect: the filters as the server will read them (the date's cut-off is taken when the search runs).
  const filterKey = JSON.stringify([parsed.unread, parsed.later, parsed.afterHours, parsed.feedWord, parsed.feedId, parsed.folderWord, parsed.folderId]);
  const [data, setData] = useState<SearchData>(NO_RESULTS);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fts = enabled ? toFtsQuery(query) : '';
    const filtered = enabled && hasFilters(parsed);
    if (!fts && !filtered) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a fetch effect: results and the loading flag reset as soon as the query is empty
      setData(NO_RESULTS);
      setLoading(false);
      return;
    }
    const control = new AbortController();
    const { signal } = control;
    setLoading(true);
    const timer = setTimeout(async () => {
      const all = filterParams(parsed);
      const search = fts ? { search: fts } : {};
      // Feed, folder and Read later narrow stories only; unread and date apply to episodes and videos too.
      const { status, after } = all;
      const media = { ...(status ? { status } : {}), ...(after ? { after } : {}) };
      const articleOnly = parsed.later || parsed.feedWord !== null || parsed.folderWord !== null;
      const none = Promise.resolve({ entries: [] as Entry[], total: 0 });
      const [stories, episodes, videos, books] = await Promise.allSettled([
        api.getEntries({ ...search, ...all, limit: STORY_LIMIT, kind: 'articles' }, signal),
        articleOnly ? none : api.getEntries({ ...search, ...media, limit: MEDIA_LIMIT, kind: 'show' }, signal),
        articleOnly ? none : api.getEntries({ ...search, ...media, limit: MEDIA_LIMIT, kind: 'channel' }, signal),
        filtered || !fts ? Promise.resolve({ books: [] as Book[], matched: 0 }) : api.getBooks({ search: query.trim(), limit: OTHER_LIMIT }, signal),
      ]);
      if (signal.aborted) return;
      setData({
        stories: stories.status === 'fulfilled' ? stories.value.entries : [],
        storiesTotal: stories.status === 'fulfilled' ? stories.value.total : 0,
        episodes: episodes.status === 'fulfilled' ? episodes.value.entries : [],
        episodesTotal: episodes.status === 'fulfilled' ? episodes.value.total : 0,
        videos: videos.status === 'fulfilled' ? videos.value.entries : [],
        videosTotal: videos.status === 'fulfilled' ? videos.value.total : 0,
        books: books.status === 'fulfilled' ? books.value.books : [],
        booksTotal: books.status === 'fulfilled' ? (books.value.matched ?? books.value.books.length) : 0,
      });
      setLoading(false);
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      control.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `parsed` is read through its key
  }, [enabled, query, filterKey]);

  return { data, loading };
}

export interface FoundFeed {
  url: string;
  title: string;
}

/** The feeds at the web address the query reads as, if it reads as one. */
export function useDiscoveredFeeds(enabled: boolean, query: string) {
  const [found, setFound] = useState<FoundFeed[]>([]);
  const [looking, setLooking] = useState(false);
  const address = enabled ? urlFromQuery(query)?.url ?? null : null;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a fetch effect: the previous address's feeds are dropped as the next lookup starts
    setFound([]);
    if (!address) {
      setLooking(false);
      return;
    }
    const control = new AbortController();
    setLooking(true);
    const timer = setTimeout(async () => {
      try {
        const feeds = await api.discoverFeeds(address, control.signal);
        if (control.signal.aborted) return;
        setFound(Array.isArray(feeds) ? feeds.map((f) => ({ url: f.url, title: f.title || f.url })) : []);
      } catch {
        if (!control.signal.aborted) setFound([]);
      } finally {
        if (!control.signal.aborted) setLooking(false);
      }
    }, DISCOVER_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      control.abort();
    };
  }, [address]);

  return { found, looking };
}

let retentionDays: number | null | undefined;

/** The days of stories the server keeps (settings retention.max_age_days), or null when it does not say. Asked once. */
export function useRetentionDays(enabled: boolean): number | null {
  const [days, setDays] = useState<number | null>(retentionDays ?? null);
  useEffect(() => {
    if (!enabled || retentionDays !== undefined) return;
    let live = true;
    api
      .getSettings()
      .then((settings) => {
        const raw = settings?.retention?.max_age_days;
        const n = typeof raw === 'number' ? raw : Number(raw);
        retentionDays = Number.isFinite(n) && n > 0 ? Math.round(n) : null;
      })
      .catch(() => {
        retentionDays = null;
      })
      .finally(() => {
        if (live) setDays(retentionDays ?? null);
      });
    return () => {
      live = false;
    };
  }, [enabled]);
  return days;
}
