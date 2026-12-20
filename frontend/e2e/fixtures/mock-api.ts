/**
 * @file e2e/fixtures/mock-api.ts
 * @description Playwright helpers: serve the fixture API, seed auth and settings, freeze the clock and block
 * every request that would leave localhost, so screenshots are deterministic and need no backend.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, type Route } from '@playwright/test';
import {
  FIXED_NOW,
  TEST_USER,
  books,
  booksResponse,
  categories,
  entries,
  newSinceEntries,
  feedCounters,
  feedsWithHealth,
  manyEntries,
  feeds,
  health,
  iconFor,
  imageSvg,
  serverSettings,
  stats,
  user,
  peopleList,
  aiUsage,
} from './data';
import type { BookBookmark, BookHighlight, Category, Entry, Feed } from '../../src/types/api';
import { KEYS } from '../../src/lib/storage-keys';
import { todayMock, type TodayMockOptions } from './today';
import { must } from './must';

/** The EPUB every book's /file serves: ten chapters, built by make-tiny-epub.mjs. */
const TINY_EPUB = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'tiny.epub'));

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/**
 * A small stand-in for the API's FTS5 MATCH on titles: a query of double-quoted words ("x", or "x"* for a prefix) needs every word;
 * anything unquoted is a plain substring.
 */
export function matchesFts(title: string, search: string): boolean {
  const text = title.toLowerCase();
  const terms = [...search.matchAll(/"((?:[^"]|"")*)"(\*?)/g)];
  if (terms.length === 0) return text.includes(search.toLowerCase());
  return terms.every(([, raw, star]) => {
    const word = raw.replace(/""/g, '"').toLowerCase();
    return star ? text.split(/\s+/).some((w) => w.startsWith(word)) : text.includes(word);
  });
}

function queryEntries(list: Entry[], params: URLSearchParams) {
  let rows = list;
  const status = params.get('status');
  if (status) rows = rows.filter((e) => e.status === status);
  const entryIds = params.get('entry_ids');
  if (entryIds) {
    const wanted = new Set(entryIds.split(','));
    rows = rows.filter((e) => wanted.has(e.id));
  }
  if (params.get('starred') === 'true') rows = rows.filter((e) => e.starred);
  const after = Number(params.get('after'));
  if (after) rows = rows.filter((e) => Date.parse(e.published_at) / 1000 > after);
  const search = params.get('search');
  if (search) rows = rows.filter((e) => matchesFts(e.title, search));
  const categoryId = params.get('category_id');
  if (categoryId) rows = rows.filter((e) => e.feed?.category.id === categoryId);
  if (params.get('direction') === 'asc') rows = [...rows].reverse();
  const offset = Number(params.get('offset') ?? 0);
  const limit = Number(params.get('limit') ?? rows.length);
  return { total: rows.length, entries: rows.slice(offset, offset + limit) };
}

/** Route handler for everything under /v1 plus /health and the harness' own image paths. */
export interface MockOptions {
  /** Serve zero entries everywhere (feeds, folders and counters stay), to show the empty states. */
  empty?: boolean;
  /** Serve this many extra unread articles (older than the regular ones), paginated like the API, for virtualization checks. */
  manyEntries?: number;
  /**
   * Serve the feed list with health (last story, failing since) and keep feed and folder changes: POST/PUT/DELETE on
   * /v1/feeds and /v1/categories change what the next GET returns, and are recorded in `calls`.
   */
  feeds?: { calls: { method: string; path: string; body: unknown }[] };
  /** Serve this many unread stories published after the clock: Today's answer counts them (the "N new" pill) and Add them adds them; the bind never sees them. */
  newSince?: number;
  /** Today's earlier issues (fixtures/today.ts). */
  today?: TodayMockOptions;
  /** Record every PUT /entries (mark read or unread) here: `{ entry_ids, status }`. */
  entryCalls?: { entry_ids: string[]; status: string }[];
  /**
   * Record every PUT /entries/:id/bookmark here: `{ id, body }`, where `body` is the parsed JSON (`{ starred }`) or null when none was sent.
   * The handler keeps `starred` per entry whether or not this is set: a body sets the flag, no body toggles it, and the
   * entry lists and GET /entries/:id serve the new value.
   */
  bookmarkCalls?: { id: string; body: { starred?: boolean } | null }[];
  /** Leave `KEYS.readLaterMerged` unset so the one-time Starred merge runs; by default it is seeded as 'done'. */
  readLaterMigration?: boolean;
  /** Leave the article fetch (`/entries/:id/fetch-content`) to a `page.route` the spec registered before mockApi, instead of answering with the story. */
  ownFetchContent?: boolean;
  /** The other suite apps `GET /api/suite/apps` lists (the rail's app switcher). Defaults to one, Drift, so the desktop baselines show the switcher; `[]` is an app Yard did not install. */
  suiteApps?: { id: string; name: string; url: string }[];
}

/** What a feed or category write sends: only the fields the fixtures read. */
export type FeedCallBody = {
  feed_url?: string;
  kind?: string;
  disabled?: boolean;
  content_source?: string;
  title?: string;
  category_id?: string;
  content_fetch_policy?: Feed['content_fetch_policy'];
  ids?: string[];
};

/** The paths vite.config.ts proxies to the backend, on the harness' own host. */
const BACKEND_PATH = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/(api|v1|art|files|cover|cover-proxy|health)(\/|\?|$)/;

export async function mockApi(page: Page, options: MockOptions = {}): Promise<void> {
  const base = entries;
  const baseEntries = options.manyEntries ? [...base, ...manyEntries(options.manyEntries)] : base;
  // The flag a bookmark call changed, per entry: the lists below serve it, so Read later behaves like the real server.
  const starredNow = new Map<string, boolean>();
  const withStars = (list: Entry[]): Entry[] =>
    starredNow.size === 0 ? list : list.map((e) => (starredNow.has(e.id) ? { ...e, starred: starredNow.get(e.id) ?? e.starred } : e));
  const allEntries = () => withStars(baseEntries);
  const regularEntries = () => withStars(entries);
  if (!options.readLaterMigration) {
    await page.addInitScript((key) => localStorage.setItem(key, 'done'), KEYS.readLaterMerged);
  }
  // Registered first so it has the lowest priority: anything not served below must stay on localhost.
  await page.route('**/*', (route) => {
    const { hostname, protocol } = new URL(route.request().url());
    if (protocol === 'data:' || protocol === 'blob:' || hostname === 'localhost' || hostname === '127.0.0.1') {
      return route.fallback();
    }
    return route.abort('blockedbyclient');
  });

  // The backend's paths (the ones vite.config.ts proxies to API_URL, :3011 by default) never reach the network: a request no mock
  // below answers would go through the proxy to whatever listens there (often a Yard-managed Lighthouse) and make a spec depend on it.
  // On the context, so it runs after every page route, a spec's own included, has fallen back.
  await page.context().route(BACKEND_PATH, (route) => {
    const { pathname } = new URL(route.request().url());
    console.warn(`[e2e] unmocked backend request: ${route.request().method()} ${pathname}`);
    return json(route, { error: `unmocked: ${pathname}` }, 404);
  });

  await page.route('**/health', (route) => json(route, health));
  // Standalone, not managed by Yard, so /login shows the password form. Unmocked, the dev proxy would forward it to
  // whatever listens on :3011 (often a Yard-managed Lighthouse), and the sign-in specs would get Continue with Yard instead.
  await page.route('**/api/suite/info', (route) => json(route, { managed: false }));
  await page.route('**/api/suite/apps', (route) => json(route, { apps: options.suiteApps ?? [{ id: 'drift', name: 'Drift', url: 'https://drift.test' }] }));
  await mockPocketBaseAuth(page);

  await page.route('**/e2e-img/*.svg', (route) => {
    const n = Number(/(\d+)\.svg$/.exec(route.request().url())?.[1] ?? 0);
    return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: imageSvg(n) });
  });

  // Book highlights are kept per page so a spec can create one and see it come back.
  const highlights = new Map<string, BookHighlight[]>();
  const bookmarks = new Map<string, BookBookmark[]>();
  let nextBookmarkId = 100;
  let nextHighlightId = 100;  // highlight ids are strings on the wire; the counter makes them

  let feedList: Feed[] = options.feeds ? feedsWithHealth.map((f) => ({ ...f })) : feeds;
  let categoryList: Category[] = [...categories];
  let nextId = 100;
  // Saved views and mute rules: kept in memory, shaped as the API's.
  let views: Array<{ id: string; name: string; query: string; position: number }> = [];
  const muteRules: Array<Record<string, unknown>> = [];

  // `empty` empties Today too: the server binds the edition from the unread stories, so with none it binds no sections.
  const today = todayMock(FIXED_NOW, options.empty ? () => [] : regularEntries, () => categoryList, () => (options.newSince ? newSinceEntries(options.newSince) : []), options.today);

  await page.route('**/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^.*\/v1/, '');
    const method = request.method();

    const hm = /^\/books\/([^/]+)\/highlights(?:\/([^/]+))?$/.exec(path);
    if (hm) {
      const bookId = hm[1];
      const list = highlights.get(bookId) ?? [];
      if (method === 'POST') {
        const body = request.postDataJSON() as { cfi_range: string; text: string; note?: string; color?: string; chapter?: string };
        const created: BookHighlight = {
          id: String(nextHighlightId++),
          book_id: bookId,
          cfi_range: body.cfi_range,
          text: body.text,
          note: body.note ?? '',
          color: body.color ?? 'yellow',
          chapter: body.chapter ?? '',
          created_at: FIXED_NOW.toISOString(),
        };
        highlights.set(bookId, [created, ...list]);
        return json(route, created, 201);
      }
      if (method === 'PUT') {
        const patch = request.postDataJSON() as Partial<BookHighlight>;
        const updated = list.map((h) => (h.id === hm[2] ? { ...h, ...patch } : h));
        highlights.set(bookId, updated);
        return json(route, updated.find((h) => h.id === hm[2]) ?? {});
      }
      if (method === 'DELETE') {
        highlights.set(bookId, list.filter((h) => h.id !== hm[2]));
        return json(route, {});
      }
      if (method === 'GET') return json(route, list);
    }

    // Bookmarks of a book, kept per page like the highlights.
    const bm = /^\/books\/([^/]+)\/bookmarks(?:\/([^/]+))?$/.exec(path);
    if (bm) {
      const list = bookmarks.get(bm[1]) ?? [];
      if (method === 'POST') {
        const body = request.postDataJSON() as { cfi: string; chapter?: string; snippet?: string };
        const created: BookBookmark = { id: String(nextBookmarkId++), book_id: bm[1], cfi: body.cfi, chapter: body.chapter ?? '', snippet: body.snippet ?? '', created_at: FIXED_NOW.toISOString() };
        bookmarks.set(bm[1], [created, ...list]);
        return json(route, created, 201);
      }
      if (method === 'DELETE') {
        bookmarks.set(bm[1], list.filter((b) => b.id !== bm[2]));
        return json(route, { ok: true });
      }
      if (method === 'GET') return json(route, list);
    }

    if (method === 'POST' && path === '/discover') {
      const asked = (request.postDataJSON() as { url?: string } | null)?.url ?? '';
      const host = new URL(asked).hostname.replace(/^www\./, '');
      return json(route, [{ url: `https://${host}/feed.xml`, title: `${host} feed`, type: 'rss', site_url: `https://${host}/`, latest: [], per_week: 0 }]);
    }
    if (method !== 'GET' && options.feeds) {
      let body: FeedCallBody = {};
      let recorded: unknown;
      try {
        body = request.postDataJSON() as FeedCallBody;
        recorded = body;
      } catch {
        recorded = request.postData();
      }
      options.feeds.calls.push({ method, path, body: recorded });
      let m: RegExpExecArray | null;
      if (method === 'POST' && path === '/feeds') {
        const id = String(nextId++);
        const category = categoryList.find((c) => c.id === body?.category_id) ?? categoryList[0];
        const feedUrl = must(body.feed_url, 'feed_url');
        const host = new URL(feedUrl).host;
        feedList = [
          ...feedList,
          {
            ...feedsWithHealth[0],
            id,
            title: body.title ?? host,
            feed_url: feedUrl,
            site_url: `https://${host}/`,
            content_fetch_policy: body.content_fetch_policy ?? 'rss_only',
            category,
            icon: undefined,
            last_entry_at: null,
            entries_30d: 0,
          },
        ];
        return json(route, { feed_id: id }, 201);
      }
      if (method === 'PUT' && (m = /^\/feeds\/([^/]+)$/.exec(path))) {
        feedList = feedList.map((f) => {
          if (f.id !== m?.[1]) return f;
          const next = { ...f, ...body } as Feed;
          if (body?.category_id != null) next.category = categoryList.find((c) => c.id === body.category_id) ?? f.category;
          return next;
        });
        return json(route, feedList.find((f) => f.id === m?.[1]));
      }
      if (method === 'DELETE' && (m = /^\/feeds\/([^/]+)$/.exec(path))) {
        feedList = feedList.filter((f) => f.id !== m?.[1]);
        return route.fulfill({ status: 204 });
      }
      if (method === 'POST' && path === '/categories') {
        const created: Category = { id: String(nextId++), title: must(body.title, 'title'), user_id: '1', hide_globally: false };
        categoryList = [...categoryList, created];
        return json(route, created, 201);
      }
      if (method === 'PUT' && path === '/categories/order') {
        const ids = body.ids ?? [];
        categoryList = ids.map((id, position) => ({ ...must(categoryList.find((c) => c.id === id), `category ${id}`), position }));
        return json(route, categoryList);
      }
      if (method === 'PUT' && (m = /^\/categories\/([^/]+)$/.exec(path))) {
        categoryList = categoryList.map((c) => (c.id === m?.[1] ? { ...c, ...body } : c));
        return json(route, categoryList.find((c) => c.id === m?.[1]));
      }
      if (method === 'DELETE' && (m = /^\/categories\/([^/]+)$/.exec(path))) {
        categoryList = categoryList.filter((c) => c.id !== m?.[1]);
        return route.fulfill({ status: 204 });
      }
    }

    if (method === 'PUT' && path === '/entries' && options.entryCalls) {
      options.entryCalls.push(request.postDataJSON() as { entry_ids: string[]; status: string });
      return json(route, {});
    }

    const bookmark = method === 'PUT' ? /^\/entries\/([^/]+)\/bookmark$/.exec(path) : null;
    if (bookmark) {
      const id = bookmark[1];
      let body: { starred?: boolean } | null;
      try {
        body = request.postDataJSON() as { starred?: boolean } | null;
      } catch {
        body = null;
      }
      options.bookmarkCalls?.push({ id, body });
      const current = starredNow.get(id) ?? entries.find((e) => e.id === id)?.starred ?? false;
      starredNow.set(id, typeof body?.starred === 'boolean' ? body.starred : !current);
      return route.fulfill({ status: 204 });
    }

    let m: RegExpExecArray | null;
    // Highlights in stories: none unless a test says otherwise (the Commonplace and the Feeds pane count ask for them).
    // Compass is there and offers the computer voice (Listen needs it); no stored machine text in the fixtures.
    if (path === '/ai' && method === 'GET') {
      const on = { summary: true, today: true, voice: true, related: true, translate: true, digest: true };
      return json(route, { configured: true, can: on, show: on, hidden: [], languages: ['en', 'nl'], voice_by_lang: { en: 'en-charles', nl: 'nl-alba' }, voices: [{ id: 'en-charles', name: 'Charles', lang: 'en-GB', gender: 'male' }, { id: 'nl-alba', name: 'Alba', lang: 'nl-NL', gender: 'female' }], models: { text: 'Qwen3.5-4B', voice: 'Pocket TTS' } });
    }
    if (await today(route, method, path)) return;
    if (path === '/highlights' && method === 'GET') return json(route, []);
    if (/^\/entries\/[^/]+\/highlights$/.test(path) && method === 'GET') return json(route, []);
    if (path === '/views' && method === 'GET') return json(route, views);
    if (path === '/views' && method === 'POST') {
      const body = request.postDataJSON() as { name: string; query: string };
      const created = { id: `view-${nextId++}`, name: body.name, query: body.query, position: views.length };
      views = [...views, created];
      return json(route, created, 201);
    }
    if (path === '/views/order' && method === 'PUT') {
      const ids = (request.postDataJSON() as { ids: string[] }).ids;
      views = ids.flatMap((id, i) => views.filter((v) => v.id === id).map((v) => ({ ...v, position: i })));
      return json(route, views);
    }
    if ((m = /^\/views\/([^/]+)$/.exec(path))) {
      if (method === 'DELETE') {
        views = views.filter((v) => v.id !== m?.[1]);
        return route.fulfill({ status: 204 });
      }
      if (method === 'PUT') {
        const body = request.postDataJSON() as { name?: string; query?: string };
        views = views.map((v) => (v.id === m?.[1] ? { ...v, ...body } : v));
        return json(route, views.find((v) => v.id === m?.[1]));
      }
    }
    if (path === '/mute-rules' && method === 'GET') return json(route, muteRules);
    if (path === '/mute-rules' && method === 'POST') {
      const body = request.postDataJSON() as Record<string, unknown>;
      const rule = { id: `rule-${nextId++}`, scope_id: '', ...body };
      muteRules.push(rule);
      return json(route, { rule, count: 0, entry_ids: [] }, 201);
    }
    if ((m = /^\/mute-rules\/([^/]+)$/.exec(path)) && method === 'DELETE') {
      const at = muteRules.findIndex((r) => r.id === m?.[1]);
      if (at >= 0) muteRules.splice(at, 1);
      return route.fulfill({ status: 204 });
    }

    if (method !== 'GET') return json(route, {});

    if (path === '/me') return json(route, user);
    // No other device has read anything (handoff), and a feed's front page has no stats to show.
    if (path === '/entries/progress') return json(route, []);
    // Fetching a story's article: answered with the story, unless the spec asks for its own `page.route` registered before mockApi.
    const fetchContent = /^\/entries\/([^/]+)\/fetch-content$/.exec(path);
    if (fetchContent) {
      if (options.ownFetchContent) return route.fallback();
      // Answered with the story itself, so a reader that fetches its article on open (a Hacker News story, an On open feed) shows no error banner.
      const story = regularEntries().find((e) => e.id === fetchContent[1]);
      return story ? json(route, story) : json(route, { error: 'not found' }, 404);
    }
    if (/^\/feeds\/[^/]+\/stats$/.test(path)) return json(route, { error: 'no stats in fixtures' }, 404);
    if (path === '/categories') return json(route, categoryList);
    if (path === '/feeds') return json(route, feedList);
    if (path === '/feeds/counters') return json(route, feedCounters);
    if (options.empty && (path === '/entries' || /^\/(feeds|categories)\/[^/]+\/entries$/.test(path))) {
      return json(route, { total: 0, entries: [] });
    }
    if (path === '/entries') {
      const fresh = options.newSince && url.searchParams.has('after') ? newSinceEntries(options.newSince) : [];
      return json(route, queryEntries([...fresh, ...allEntries()], url.searchParams));
    }
    if (path === '/settings') return json(route, serverSettings);
    if (path === '/settings/stats') return json(route, stats);
    if (path === '/people' && method === 'GET') return json(route, peopleList);
    if (path === '/ai/usage' && method === 'GET') return json(route, aiUsage);
    // Books' reading-app address (Settings › Books, Other reading apps).
    if (path === '/book-opds' && method === 'GET') return json(route, { token: 'opds-token-fixture', path: '/opds/opds-token-fixture' });
    if (path === '/books') {
      const q = url.searchParams.get('search')?.toLowerCase();
      const found = q ? books.filter((b) => `${b.title} ${b.author}`.toLowerCase().includes(q)) : books;
      return json(route, q ? { total: found.length, books: found } : booksResponse);
    }

    if ((m = /^\/feeds\/([^/]+)\/icon$/.exec(path))) return json(route, iconFor(m[1]));
    if ((m = /^\/icons\/([^/]+)$/.exec(path))) return json(route, iconFor(m[1]));
    if ((m = /^\/feeds\/([^/]+)\/entries$/.exec(path))) {
      return json(route, queryEntries(regularEntries().filter((e) => e.feed_id === m?.[1]), url.searchParams));
    }
    if ((m = /^\/feeds\/([^/]+)$/.exec(path))) {
      const feed = feeds.find((f) => f.id === m?.[1]);
      return feed ? json(route, feed) : json(route, { error: 'not found' }, 404);
    }
    if ((m = /^\/categories\/([^/]+)\/entries$/.exec(path))) {
      return json(
        route,
        queryEntries(regularEntries().filter((e) => e.feed?.category.id === m?.[1]), url.searchParams),
      );
    }
    if ((m = /^\/entries\/([^/]+)$/.exec(path))) {
      const entry = regularEntries().find((e) => e.id === m?.[1]);
      return entry ? json(route, entry) : json(route, { error: 'not found' }, 404);
    }
    if ((m = /^\/books\/([^/]+)\/cover$/.exec(path))) {
      return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: imageSvg(200 + (Number(m[1]) || 0), 400, 600) });
    }
    if ((m = /^\/books\/([^/]+)\/progress$/.exec(path))) {
      const progress = books.find((b) => b.id === m?.[1])?.reading_progress;
      return json(route, progress ?? { cfi: '', percentage: 0, chapter: '', updated_at: null });
    }
    if (/^\/books\/[^/]+\/file$/.test(path)) {
      return route.fulfill({ status: 200, contentType: 'application/epub+zip', body: TINY_EPUB });
    }
    if ((m = /^\/books\/([^/]+)$/.exec(path))) {
      const book = books.find((b) => b.id === m?.[1]);
      return book ? json(route, book) : json(route, { error: 'not found' }, 404);
    }

    console.warn(`[e2e] unmocked API request: ${method} ${path}`);
    return json(route, { error: `unmocked: ${path}` }, 404);
  });
}

/** A Hacker News thread as a spec writes it (Algolia's item shape, the easiest to type by hand). */
export interface HnFixture {
  id: number | string;
  created_at: string;
  author: string | null;
  title?: string;
  url?: string;
  text: string | null;
  points?: number | null;
  children: HnFixture[];
}

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const hnCount = (items: HnFixture[]): number => items.reduce((n, c) => n + 1 + hnCount(c.children), 0);
const hnComment = (item: HnFixture, parent: number, depth: number): unknown => ({
  id: Number(item.id),
  by: item.author || '[deleted]',
  time: seconds(item.created_at),
  text: item.text || '',
  parent,
  depth,
  ...(item.children.length ? { children: item.children.map((c) => hnComment(c, Number(item.id), depth + 1)) } : {}),
});

/** What `GET /v1/comments/hn/:id` answers for a fixture thread: `{story, comments}` (docs/api/outside.md). */
export function hnResponse(thread: HnFixture) {
  return {
    story: { id: Number(thread.id), type: 'story', by: thread.author ?? undefined, time: seconds(thread.created_at), title: thread.title, url: thread.url, text: thread.text ?? undefined, score: thread.points ?? undefined, descendants: hnCount(thread.children) },
    comments: thread.children.filter((c) => c.author).map((c) => hnComment(c, Number(thread.id), 0)),
  };
}

/** Serve a Hacker News thread through Lighthouse, as the app now asks for it (the browser no longer calls hn.algolia.com). */
export async function mockHnThread(page: Page, thread: HnFixture): Promise<void> {
  await page.route('**/v1/comments/hn/*', (route) => json(route, hnResponse(thread)));
}

/** A PocketBase-shaped token the harness hands out: far from expiry, so the app never tries to renew it. */
export const E2E_TOKEN = (() => {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ id: 'e2euser000000001', type: 'auth', collectionId: 'users', exp: Math.floor(FIXED_NOW.getTime() / 1000) + 10 * 24 * 3600 })}.e2e`;
})();

/**
 * PocketBase's own sign-in and renewal, which the app calls on `/api`: `auth-with-password` accepts the fixture user and answers 400 `{message}` for any other (as PocketBase does), `auth-refresh` answers a token again.
 */
export async function mockPocketBaseAuth(page: Page): Promise<void> {
  await page.route('**/api/collections/users/auth-with-password', async (route) => {
    const body = route.request().postDataJSON() as { identity?: string; password?: string } | null;
    if (body?.identity === TEST_USER.email && body.password === TEST_USER.password) {
      return json(route, { token: E2E_TOKEN, record: { id: 'e2euser000000001', email: TEST_USER.email } });
    }
    return json(route, { status: 400, message: 'Failed to authenticate.', data: {} }, 400);
  });
  await page.route('**/api/collections/users/auth-refresh', (route) => json(route, { token: E2E_TOKEN, record: { id: 'e2euser000000001', email: TEST_USER.email } }));
}

/** Log in as the fixture user: the auth store reads this blob, and the session reads the token, before the app mounts. */
export async function seedAuth(page: Page, key: string = KEYS.auth): Promise<void> {
  await page.addInitScript(([tokenKey, token]) => localStorage.setItem(tokenKey, token), [KEYS.authToken, E2E_TOKEN]);
  await page.addInitScript(
    ([key, blob]) => localStorage.setItem(key, blob),
    [
      key,
      JSON.stringify({
        state: { user, username: TEST_USER.email, serverUrl: '' },
        version: 1,
      }),
    ],
  );
}

/** The settings blob version the fixtures write: the store's current one, so no migration rewrites what a spec seeds. */
export const SETTINGS_VERSION = 20;

/**
 * Write the persisted settings before load. The store merges this over its defaults, so a partial blob is fine.
 * The specs were written for the List layout, so it is seeded unless a spec asks for another (new views open as
 * Cards in the app).
 */
export async function seedSettings(
  page: Page,
  settings: Record<string, unknown> = {},
  key: string = KEYS.settings,
): Promise<void> {
  const state = { theme: 'light', defaultViewMode: 'list', ...settings };
  await page.addInitScript(
    ([key, blob]) => localStorage.setItem(key, blob),
    [key, JSON.stringify({ state, version: SETTINGS_VERSION })],
  );
}

/** Freeze Date at FIXED_NOW (timers keep running) so relative dates render identically. */
export async function freezeTime(page: Page): Promise<void> {
  await page.clock.setFixedTime(FIXED_NOW);
}

/** Everything a screenshot test needs: network, login, settings and clock. Call before page.goto. */
export async function setupApp(
  page: Page,
  settings: Record<string, unknown> = {},
  options: MockOptions = {},
): Promise<void> {
  await mockApi(page, options);
  await seedAuth(page);
  await seedSettings(page, settings);
  await freezeTime(page);
}

/**
 * Open the story list from wherever the app starts (it starts on Today): the pane's row on a desktop, the Feeds tab and then the row on the phone
 * (Read later is a row there too). Waits for the view to be current: the pane row (desktop) or the large title (phone), because `story-list` is not on the page for an empty view or for Cards. The first load of a dev server can reload the page once while it
 * optimises dependencies, which sends the app back to Today: the steps are tried again until the list shows.
 */
export async function openList(page: Page, row: 'All feeds' | 'Read later' = 'All feeds'): Promise<void> {
  const name = new RegExp(`^${row}`);
  const pane = page.getByTestId('pane');
  const tabs = page.getByTestId('phone-tabs');
  const rail = page.getByTestId('rail');
  await expect(async () => {
    await expect(rail.or(tabs)).toBeVisible({ timeout: 5_000 });
    if (await tabs.isVisible()) {
      // Read later is a row of the Feeds screen. Tapping Feeds while one of its lists is open only scrolls that list, so the back button returns to the index first.
      await tabs.getByRole('button', { name: 'Feeds', exact: true }).click({ timeout: 5_000 });
      const back = page.getByRole('button', { name: 'Back to Feeds' });
      if (await back.isVisible()) await back.click({ timeout: 5_000 });
      await page.getByTestId('phone-feeds').getByRole('button', { name }).click({ timeout: 5_000 });
    } else {
      // Today has no pane: the rail's Feeds button leaves it for All feeds. Where the pane is tucked away (a narrow stage), the rail's show-pane button floats it over the stage; picking a row closes it again.
      await rail.getByRole('button', { name: 'Feeds', exact: true }).click({ timeout: 5_000 });
      if (row !== 'All feeds') {
        if (!(await pane.isVisible())) await page.getByTestId('rail-show-pane').click({ timeout: 5_000 });
        const floating = page.getByTestId('floating-pane');
        const where = (await floating.isVisible()) ? floating : page;
        await where.getByTestId('pane').getByRole('button', { name }).click({ timeout: 5_000 });
      }
    }
    if (await tabs.isVisible()) await expect(page.getByRole('heading', { name: row, level: 1 })).toBeVisible({ timeout: 5_000 });
    else {
      // The edition is gone; where the pane is docked its row is current (a tucked pane closed itself when the row was followed).
      await expect(page.getByTestId('edition')).toHaveCount(0, { timeout: 5_000 });
      if ((await page.getByTestId('desktop-shell').getAttribute('data-pane')) === 'docked') {
        await expect(pane.getByRole('button', { name })).toHaveAttribute('aria-current', 'page', { timeout: 5_000 });
      }
    }
  }).toPass({ timeout: 45_000 });
}
