/**
 * @file test-fixtures.ts
 * @description Test data for the edition's layout: about 80 unread stories over 5 folders (with pictures, long reads, shorts and one real quote), made by a seeded generator so every run sees the same stories, and `makeBinding`, an edition of them in the shape the server binds (Top stories, folders in order, Long reads, a Briefing, with their caps). The real choosing is the server's (backend/internal/edition); this is only a stand-in that gives the layout tests realistic sections.
 * Used by: the edition layout tests, components/edition/dev/EditionGallery (the e2e gallery).
 */
import type { Category, Entry, Feed } from '@/types/api';
import { rng, seedOf } from './seed';
import type { EditionBinding, EditionSection, StoryCard } from './types';

export interface EditionFolder {
  id: string;
  title: string;
  hidden: boolean;
}

export const NOW = new Date(2026, 9, 26, 7, 42, 0);

const TITLES = [
  'The last lighthouse keepers and the coast that still needs them',
  'A new chip design promises weeks of battery life',
  'Why the city is planting forests on its rooftops',
  'Ten small changes that made my kitchen calmer',
  'Inside the quiet comeback of the paper map',
  'Markets shrug off another surprise rate decision',
  'How a village in the Alps runs entirely on its own water',
  'Review: the keyboard that finally gets the basics right',
  'What we learned from a year of four-day weeks',
  'The slow rise of the electric ferry',
  'Short notes on a long winter',
  'Open source maintainers are tired and they are saying so',
  'A field guide to the birds of the ring road',
  'Rust in production: lessons from three years',
  'The case for boring technology, again',
  'Seven recipes for the end of the garden',
  'Notes from the night train to Vienna',
  'Local elections: what is actually on the ballot',
  'The bakery that opens at four in the morning',
  'Typography for people who hate typography',
];

export interface FixtureOptions {
  count?: number;
  seed?: number;
  /** Fraction of stories with a picture (0 to 1). */
  pictures?: number;
  folders?: number;
  /** Put one real blockquote in the Nth story. */
  quoteAt?: number | null;
}

export interface Fixture {
  entries: Entry[];
  folders: EditionFolder[];
}

const category = (id: string, title: string, hide = false): Category => ({ id, title, user_id: '1', hide_globally: hide, position: Number(id) });

export function makeFixture(opts: FixtureOptions = {}): Fixture {
  const { count = 80, seed = 7, pictures = 0.55, folders: nFolders = 5, quoteAt = 9 } = opts;
  const rand = rng(seed);
  const names = ['News', 'Technology', 'Making', 'Culture', 'Money', 'Science', 'Travel'];
  const cats = Array.from({ length: nFolders }, (_, i) => category(String(i + 1), names[i % names.length]));
  const feeds: Feed[] = [];
  for (let i = 0; i < nFolders * 2; i++) {
    feeds.push({ id: String(100 + i), title: `Feed ${i + 1}`, hide_globally: false, category: cats[i % nFolders] } as Feed);
  }
  const entries: Entry[] = [];
  for (let i = 0; i < count; i++) {
    const feed = feeds[Math.floor(rand() * feeds.length)];
    const picture = rand() < pictures;
    const r = rand();
    const minutes = r < 0.15 ? 12 + Math.floor(rand() * 10) : r < 0.45 ? 1 + Math.floor(rand() * 2) : 3 + Math.floor(rand() * 8);
    const title = `${TITLES[i % TITLES.length]}${i >= TITLES.length ? ` (${i})` : ''}`;
    const quote = i === quoteAt ? '<blockquote>The sea does not care how long we have been here, only how well we keep the light.</blockquote>' : '';
    entries.push({
      id: String(1000 + i),
      user_id: '1',
      feed_id: feed.id,
      status: 'unread',
      hash: String(i),
      title,
      url: `https://example.com/${i}`,
      comments_url: '',
      published_at: new Date(NOW.getTime() - i * 17 * 60_000).toISOString(),
      created_at: new Date(NOW.getTime() - i * 17 * 60_000).toISOString(),
      changed_at: new Date(NOW.getTime() - i * 17 * 60_000).toISOString(),
      content: `<p>${title} is the kind of story that has something to say about the week and a few sentences to say it in, so the dek has some words to work with.</p>${quote}`,
      author: '',
      share_code: '',
      starred: false,
      reading_time: minutes,
      image_url: picture ? `https://img.example.com/${i}.jpg` : undefined,
      enclosures: null,
      feed,
      tags: [],
    });
  }
  return { entries, folders: cats.map((c) => ({ id: c.id, title: c.title, hidden: false })) };
}

const textOf = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

/** A story's card, as the server makes it, for test data. */
export function cardOf(e: Entry): StoryCard {
  const quote = /<blockquote[^>]*>([\s\S]*?)<\/blockquote>/i.exec(e.content ?? '');
  const q = quote ? textOf(quote[1]) : '';
  const text = textOf((e.content ?? '').replace(/<blockquote[\s\S]*?<\/blockquote>/gi, ''));
  return {
    id: e.id,
    feedId: e.feed_id,
    feedTitle: e.feed?.title ?? '',
    folderId: e.feed?.category?.id ?? null,
    title: e.title,
    excerpt: text.length > 240 ? `${text.slice(0, 240).trim()}…` : text,
    picture: e.image_url ?? null,
    strongPicture: !!e.image_url,
    minutes: e.reading_time,
    publishedAt: e.published_at,
    url: e.url,
    quote: q.length >= 40 && q.length <= 240 ? q : null,
    ...(e.tags?.length ? { tags: e.tags.slice(0, 6) } : null),
    ...(e.feed?.category?.title ? { folderName: e.feed.category.title } : null),
  };
}

const dayOf = (d: Date) => {
  const day = d.getHours() < 6 ? new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1) : d;
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
};

/** A morning edition of the fixture's stories, laid out in sections as the server would bind them. */
export function makeBinding(opts: FixtureOptions = {}, now: Date = NOW): EditionBinding {
  return bindFixture(makeFixture(opts), now);
}

/** An edition of these stories (unread ones only), in sections as the server would bind them. */
export function bindFixture(f: Fixture, now: Date = NOW): EditionBinding {
  const newest = f.entries.filter((e) => e.status === 'unread').sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at) || b.id.localeCompare(a.id));
  const cards: Record<string, StoryCard> = {};
  for (const e of newest) cards[e.id] = cardOf(e);
  const top: string[] = [];
  const perFeed = new Map<string, number>();
  for (const e of newest) {
    if (top.length >= 5) break;
    const c = cards[e.id];
    if (!(c.strongPicture || c.minutes >= 12) || (perFeed.get(e.feed_id) ?? 0) >= 2) continue;
    top.push(e.id);
    perFeed.set(e.feed_id, (perFeed.get(e.feed_id) ?? 0) + 1);
  }
  const rest = newest.filter((e) => !top.includes(e.id));
  const long = rest.filter((e) => e.reading_time >= 12).slice(0, 4).map((e) => e.id);
  const folders = f.folders.filter((x) => !x.hidden).map((x) => ({ ...x, ids: rest.filter((e) => !long.includes(e.id) && e.feed?.category?.id === x.id).slice(0, 12).map((e) => e.id) }));
  const briefing = folders.filter((x) => x.ids.length > 0 && x.ids.length < 3).flatMap((x) => x.ids).slice(0, 9);
  const all: EditionSection[] = [
    { id: 'top', kind: 'top', title: 'Top stories', folderId: null, storyIds: top },
    ...folders.filter((x) => x.ids.length >= 3).map((x): EditionSection => ({ id: `folder:${x.id}`, kind: 'folder', title: x.title, folderId: x.id, storyIds: x.ids })),
    { id: 'long', kind: 'long', title: 'Long reads', folderId: null, storyIds: long },
    { id: 'briefing', kind: 'briefing', title: 'Briefing', folderId: null, storyIds: briefing },
  ];
  const sections = all.filter((s) => s.storyIds.length > 0);
  let total = sections.reduce((n, s) => n + s.storyIds.length, 0);
  while (total > 60) {
    const brief = sections.find((s) => s.kind === 'briefing' && s.storyIds.length > 0);
    const target = brief ?? sections.filter((s) => s.kind === 'folder').reduce((a, b) => (b.storyIds.length >= a.storyIds.length ? b : a));
    target.storyIds.pop();
    total -= 1;
  }
  const kept = sections.filter((s) => s.storyIds.length > 0);
  const used = new Set(kept.flatMap((s) => s.storyIds));
  const date = dayOf(now);
  return {
    v: 1,
    date,
    boundAt: now.getTime(),
    seed: seedOf(date),
    sections: kept,
    cards: Object.fromEntries(Object.entries(cards).filter(([id]) => used.has(id))),
    opened: [],
    quoteStoryId: null,
    anchor: null,
    pageCache: {},
  };
}
