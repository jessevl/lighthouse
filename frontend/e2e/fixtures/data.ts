/**
 * @file e2e/fixtures/data.ts
 * @description Deterministic API fixtures for the Playwright harness, typed against src/types/api.ts so they
 * stay in sync with the API contract. Every date is relative to FIXED_NOW, which the specs also use as the
 * browser clock, so relative times ("3h ago") render the same on every run.
 */
import type {
  Book,
  BookHighlight,
  BookProgress,
  BooksResponse,
  Category,
  Entry,
  Feed,
  FeedCounters,
  Icon,
  User,
} from '../../src/types/api';
import type { HealthResponse } from '../../src/api/client';
import { must } from './must';

/** Saturday 2026-03-14 09:00 UTC. */
export const FIXED_NOW = new Date('2026-03-14T09:00:00.000Z');

export const TEST_USER = { username: 'reader', email: 'reader@example.com', password: 'e2e-password' } as const;

const HOUR = 3_600_000;
const iso = (msAgo: number) => new Date(FIXED_NOW.getTime() - msAgo).toISOString();

export const user: User = {
  id: '1',
  username: TEST_USER.username,
  is_admin: true,
  theme: 'light_serif',
  language: 'en_US',
  timezone: 'UTC',
  entry_sorting_direction: 'desc',
  entry_sorting_order: 'published_at',
  stylesheet: '',
  google_id: '',
  openid_connect_id: '',
  entries_per_page: 50,
  keyboard_shortcuts: true,
  show_reading_time: true,
  entry_swipe: true,
  last_login_at: iso(2 * HOUR),
};

// ---------------------------------------------------------------- categories

export const categories: Category[] = [
  { id: '1', title: 'News', user_id: '1', hide_globally: false },
  { id: '2', title: 'Tech', user_id: '1', hide_globally: false },
];

const category = (id: string) => must(categories.find((c) => c.id === id), `category ${id}`);

// --------------------------------------------------------------------- feeds

interface FeedSeed {
  id: string;
  title: string;
  host: string;
  categoryId: string;
}

const FEED_SEEDS: FeedSeed[] = [
  { id: '1', title: 'The Daily Ledger', host: 'ledger.example', categoryId: '1' },
  { id: '2', title: 'Harbor Gazette', host: 'harbor.example', categoryId: '1' },
  { id: '3', title: 'Northern Wire', host: 'wire.example', categoryId: '1' },
  { id: '4', title: 'World in Brief', host: 'brief.example', categoryId: '1' },
  { id: '5', title: 'Circuit Notes', host: 'circuit.example', categoryId: '2' },
  { id: '6', title: 'Compiler Weekly', host: 'compiler.example', categoryId: '2' },
  { id: '7', title: 'Open Source Digest', host: 'osdigest.example', categoryId: '2' },
  { id: '8', title: 'Pixel & Pine', host: 'pixelpine.example', categoryId: '2' },
  { id: '9', title: 'Slow Web', host: 'slowweb.example', categoryId: '2' },
  { id: '12', title: 'Lantern Review', host: 'lantern.example', categoryId: '1' },
];

const makeFeed = (s: FeedSeed): Feed => ({
  id: s.id,
  user_id: '1',
  feed_url: `https://${s.host}/feed.xml`,
  site_url: `https://${s.host}/`,
  title: s.title,
  source_type: 'rss',
  checked_at: iso(HOUR),
  next_check_at: iso(-HOUR),
  etag_header: '',
  last_modified_header: '',
  parsing_error_message: '',
  parsing_error_count: 0,
  scraper_rules: '',
  crawler: false,
  content_fetch_policy: 'rss_only',
  user_agent: '',
  cookie: '',
  username: '',
  password: '',
  disabled: false,
  no_media_player: false,
  ignore_http_cache: false,
  allow_self_signed_certificates: false,
  fetch_via_proxy: false,
  hide_globally: false,
  category: category(s.categoryId),
  icon: { feed_id: s.id, icon_id: s.id },
});

export const feeds: Feed[] = FEED_SEEDS.map(makeFeed);
const feedById = new Map(feeds.map((f) => [f.id, f]));

const ICON_HUES = [8, 28, 48, 150, 190, 210, 250, 280, 320, 340, 100, 20];

const svgDataUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

export const iconFor = (id: string): Icon => {
  const hue = ICON_HUES[(Number(id) - 1) % ICON_HUES.length];
  const letter = (feedById.get(id)?.title ?? '?').charAt(0);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="hsl(${hue} 55% 52%)"/><text x="16" y="22" font-family="sans-serif" font-size="17" font-weight="700" text-anchor="middle" fill="#fff">${letter}</text></svg>`;
  return { id, mime_type: 'image/svg+xml', data: svgDataUrl(svg).replace('data:', '') };
};

// ------------------------------------------------------------------- entries

/** Same-origin image paths served by the harness (see mock-api.ts). */
export const articleImage = (n: number) => `/e2e-img/article-${n}.svg`;
export const imageSvg = (n: number, w = 640, h = 360) => {
  const hue = (n * 47) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 45% 62%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360} 50% 38%)"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/></svg>`;
};

const HEADLINES = [
  'City council approves waterfront plan after long debate',
  'Why the quiet middle of the internet is the best part',
  'A field guide to reading long documents on a small screen',
  'Ferry timetable changes take effect next month',
  'The compiler that fits in a single file',
  'Local bakery wins national bread award',
  'Open source maintainers ask for fewer, better bug reports',
  'Notes from a week offline',
  'Tides, tolls and the future of the harbour',
  'Small web, big ideas: five sites worth bookmarking',
  'Understanding memory ordering without the headache',
  'Winter storm moves east, travel warnings remain',
  'How a tiny team ships a design system',
  'The case for boring technology, revisited',
  'Library hours extended through spring',
  'Pixel fonts and the craft of small type',
  'What the new transit map gets right',
  'A gentle introduction to sandboxed iframes',
  'Grid operators brace for record spring demand',
  'Interview: the cartographer of lost rivers',
];

const BODY = (title: string, imageN?: number) =>
  `${imageN ? `<p><img src="${articleImage(imageN)}" alt="" /></p>` : ''}` +
  `<p>${title}. This is fixture content used by the visual test harness; it never changes between runs.</p>` +
  '<p>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris.</p>' +
  '<p>Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.</p>';

const regularFeedIds = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '12'];

/** 60 article entries across the ten feeds, newest first. */
const articleEntries: Entry[] = Array.from({ length: 60 }, (_, i) => {
  const id = String(1000 + i);
  const feed = must(feedById.get(regularFeedIds[i % regularFeedIds.length]), 'a regular feed');
  const title = HEADLINES[i % HEADLINES.length];
  const hasImage = i % 3 !== 2;
  const published = iso(i * 2.5 * HOUR + 20 * 60_000);
  return {
    id,
    user_id: '1',
    feed_id: feed.id,
    status: i % 4 === 1 || i % 7 === 3 ? 'read' : 'unread',
    hash: `hash-${id}`,
    title: i < HEADLINES.length ? title : `${title} (part ${Math.floor(i / HEADLINES.length) + 1})`,
    url: `https://${feed.site_url.replace('https://', '')}post-${id}`,
    comments_url: '',
    published_at: published,
    created_at: published,
    changed_at: published,
    content: BODY(title, hasImage ? i : undefined),
    author: ['Ana Visser', 'Sam Okafor', 'Mira Lindqvist', 'Jo Bakker'][i % 4],
    share_code: '',
    starred: i % 9 === 0 || i === 4,
    reading_time: 2 + (i % 9),
    image_url: hasImage ? articleImage(i) : undefined,
    enclosures: null,
    feed,
    tags: [],
  };
});

/** `count` more article entries (ids from 10000), newest first and older than the regular ones, for the virtualization test. */
export function manyEntries(count: number): Entry[] {
  return Array.from({ length: count }, (_, i) => {
    const id = String(10_000 + i);
    const feed = must(feedById.get(regularFeedIds[i % regularFeedIds.length]), 'a regular feed');
    const title = `${HEADLINES[i % HEADLINES.length]} (#${i + 1})`;
    const published = iso((60 + i) * 2.5 * HOUR);
    const hasImage = i % 3 !== 2;
    return {
      id,
      user_id: '1',
      feed_id: feed.id,
      status: 'unread' as const,
      hash: `hash-${id}`,
      title,
      url: `https://${feed.site_url.replace('https://', '')}post-${id}`,
      comments_url: '',
      published_at: published,
      created_at: published,
      changed_at: published,
      content: BODY(title, hasImage ? i : undefined),
      author: 'Ana Visser',
      share_code: '',
      starred: false,
      reading_time: 2 + (i % 9),
      image_url: hasImage ? articleImage(i) : undefined,
      enclosures: null,
      feed,
      tags: [],
    };
  });
}

/**
 * `count` unread stories published after FIXED_NOW (ids from 4000), newest first, for the "N new since" pill of Today (served only with the `newSince` mock option, and only to a query with `after`, so the bind never sees them).
 */
export function newSinceEntries(count: number): Entry[] {
  return Array.from({ length: count }, (_, i) => {
    const id = String(4000 + i);
    const feed = must(feedById.get(regularFeedIds[i % regularFeedIds.length]), 'a regular feed');
    const title = `Fresh from the wire, number ${i + 1}`;
    const published = iso(-(count - i) * 60_000);
    return {
      id,
      user_id: '1',
      feed_id: feed.id,
      status: 'unread' as const,
      hash: `hash-${id}`,
      title,
      url: `https://${feed.site_url.replace('https://', '')}post-${id}`,
      comments_url: '',
      published_at: published,
      created_at: published,
      changed_at: published,
      content: BODY(title),
      author: 'Sam Okafor',
      share_code: '',
      starred: false,
      reading_time: 3,
      image_url: undefined,
      enclosures: null,
      feed,
      tags: [],
    };
  });
}

/** All entries, newest first (the API default order). */
export const entries: Entry[] = [...articleEntries].sort(
  (a, b) => Date.parse(b.published_at) - Date.parse(a.published_at),
);

export const feedCounters: FeedCounters = (() => {
  const reads: Record<string, number> = {};
  const unreads: Record<string, number> = {};
  for (const f of feeds) {
    reads[f.id] = 0;
    unreads[f.id] = 0;
  }
  for (const e of entries) {
    if (e.status === 'read') reads[e.feed_id]++;
    else if (e.status === 'unread') unreads[e.feed_id]++;
  }
  return { reads, unreads };
})();

// ------------------------------------------------------------- feed health

const DAY = 24 * HOUR;

/** What the Feeds view needs to tell one fixture feed's health from another's (ids are FEED_SEEDS ids). */
export const HEALTH_CASES = {
  failing: '3', // Northern Wire: 404 for 19 days
  quiet: '6', // Compiler Weekly: nothing for 40 days
  slow: '7', // Open Source Digest: 10 days
  paused: '9', // Slow Web: updates off
} as const;

/** The feed list as the server returns it after the health work: last_entry_at, entries_30d and failing_since. */
export const feedsWithHealth: Feed[] = feeds.map((feed) => {
  const own = entries.filter((e) => e.feed_id === feed.id);
  const newest = own.reduce<number>((max, e) => Math.max(max, Date.parse(e.published_at)), 0);
  const withDates: Feed = {
    ...feed,
    last_entry_at: newest ? new Date(newest).toISOString() : iso(2 * HOUR),
    entries_30d: own.length,
    failing_since: null,
  };
  switch (feed.id) {
    case HEALTH_CASES.failing:
      return {
        ...withDates,
        feed_url: 'https://wire.example/feed',
        parsing_error_count: 4,
        parsing_error_message: 'HTTP 404: Not Found',
        failing_since: iso(19 * DAY),
        last_entry_at: iso(19 * DAY),
      };
    case HEALTH_CASES.quiet:
      return { ...withDates, last_entry_at: iso(40 * DAY), entries_30d: 0 };
    case HEALTH_CASES.slow:
      return { ...withDates, last_entry_at: iso(10 * DAY), entries_30d: 2 };
    case HEALTH_CASES.paused:
      return { ...withDates, disabled: true };
    default:
      return { ...withDates, last_entry_at: iso(3 * HOUR) };
  }
});

// --------------------------------------------------------------------- books

const makeBook = (id: string, title: string, author: string, progress: BookProgress | null): Book => ({
  id,
  user_id: '1',
  title,
  author,
  publisher: 'Fixture Press',
  language: 'en',
  description: `${title} is a fixture book used by the visual harness.`,
  cover_path: `/v1/books/${id}/cover`,
  epub_path: `/v1/books/${id}/file`,
  file_size: 1_200_000 + Number(id) * 1000,
  isbn: `978000000000${id}`,
  tags: [],
  metadata: {},
  created_at: iso((20 + Number(id)) * 24 * HOUR),
  updated_at: iso((20 + Number(id)) * 24 * HOUR),
  reading_progress: progress,
});

// The positions are CFIs into e2e/fixtures/tiny.epub (ten chapters, /6/2 is the first spine item), which is what every book's file serves.
export const books: Book[] = [
  makeBook('1', 'The Quiet Engine', 'Mila Venn', {
    cfi: 'epubcfi(/6/10[c5]!/4/20/1:0)',
    percentage: 0.41,
    chapter: 'Night Shift',
    updated_at: iso(26 * HOUR),
  }),
  makeBook('2', 'Salt and Signal', 'Ilse Brandt', {
    cfi: 'epubcfi(/6/4[c2]!/4/10/1:0)',
    percentage: 0.12,
    chapter: 'Sparks',
    updated_at: iso(3 * 24 * HOUR),
  }),
  makeBook('3', 'Tidewater', 'Teo Marsh', {
    cfi: 'epubcfi(/6/16[c8]!/4/6/1:0)',
    percentage: 0.78,
    chapter: 'Dead Reckoning',
    updated_at: iso(5 * 24 * HOUR),
  }),
  makeBook('4', 'A Brief Atlas of Rivers', 'Tomas Reyes', null),
  makeBook('5', 'Quiet Machines', 'Nina Haddad', {
    cfi: 'epubcfi(/6/20[c10]!/4/50/1:0)',
    percentage: 1,
    chapter: 'Last Trams',
    updated_at: iso(9 * 24 * HOUR),
  }),
  makeBook('6', 'Night Ferries', 'Mila Venn', null),
  makeBook('7', 'Harbour Lights', 'Ilse Brandt', null),
  makeBook('8', 'The Long Quiet', 'Mila Venn', null),
];

export const booksResponse: BooksResponse = { total: books.length, books };
export const bookHighlights: BookHighlight[] = [];

// --------------------------------------------------------------------- misc

export const health: HealthResponse = {
  status: 'ok',
  version: 'e2e',
  modules: { nrc: { enabled: false }, books: { enabled: true }, archive_today: { enabled: false } },
  scheduler: { running: true, feeds: feeds.length, erroring: 0 },
  database: { entries: entries.length, size_mb: 12 },
  cache: { covers: books.length, size_mb: 4 },
};

export const serverSettings: Record<string, unknown> = {};

export const stats = {
  database: { size_bytes: 12_582_912, entry_count: entries.length, feed_count: feeds.length },
  cache: { covers_bytes: 1_048_576, total_bytes: 4_194_304, speech_bytes: 2_097_152 },
  // The signed-in person's library in numbers (Settings' statistics).
  library: {
    feeds: 6,
    shows: 2,
    channels: 1,
    failing: 0,
    stories: entries.length,
    unread: entries.filter((e) => e.status === 'unread').length,
    read_later: entries.filter((e) => e.starred).length,
    episodes: 4,
    videos: 3,
    up_next: 2,
    books: 3,
    books_bytes: 5_242_880,
    books_finished: 1,
    arrived: [3, 5, 2, 6, 4, 7, 3, 2, 5, 8, 4, 6, 3, 5],
  },
};

/** Who uses the server (Settings › People): the signed-in owner and one member. */
export const peopleList = {
  managed: false,
  yard_url: '',
  people: [
    { id: '1', name: 'Test User', email: 'test@example.com', role: 'owner', enabled: true, linked: false, last_login_at: '2026-11-01T08:00:00Z', created_at: '2026-01-01T08:00:00Z' },
    { id: '2', name: 'Sanne de Vries', email: 'sanne@example.com', role: 'member', enabled: true, linked: false, last_login_at: '2026-10-30T19:00:00Z', created_at: '2026-03-01T08:00:00Z' },
  ],
};

/** What Lighthouse asked of Compass (Settings › Compass, AI use). */
export const aiUsage = {
  app: 'lighthouse',
  windows: {
    '24h': {
      total: { requests: 42, ok: 40, errors: 2, cached: 9, compute_s: 316, latency: { count: 42, p50_ms: 1_800, p95_ms: 9_400 } },
      functions: {
        'text/summary': { requests: 28, ok: 27, errors: 1, compute_s: 190 },
        'text/digest': { requests: 2, ok: 2, compute_s: 64 },
        'text/translate': { requests: 6, ok: 5, errors: 1, compute_s: 38 },
        speak: { requests: 6, ok: 6, compute_s: 24 },
      },
    },
    '7d': {
      total: { requests: 268, ok: 259, errors: 9, cached: 51, compute_s: 2_140, latency: { count: 268, p50_ms: 1_700, p95_ms: 8_800 } },
      functions: {
        'text/summary': { requests: 180, compute_s: 1_260 },
        'text/digest': { requests: 14, compute_s: 430 },
        'text/translate': { requests: 40, compute_s: 260 },
        speak: { requests: 34, compute_s: 190 },
      },
    },
  },
};
