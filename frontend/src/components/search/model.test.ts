import { describe, expect, it } from 'vitest';
import type { Category, Entry, Feed } from '@/types/api';
import { buildGroups, feedRowCount, flatRows, matchFeedsAndFolders, originalUrl, rankByTitle, titleLacksTerms, scopeCounts, stepScope, SCOPES, type SearchInputs } from './model';

const entry = (id: string) => ({ id, title: `Story ${id}`, url: `https://x.test/${id}` }) as unknown as Entry;
const feed = (id: string, title: string) =>
  ({ id, title, site_url: `https://${title.toLowerCase()}.test/`, feed_url: `https://${title.toLowerCase()}.test/feed` }) as unknown as Feed;
const folder = (id: string, title: string) => ({ id, title }) as Category;

const base: SearchInputs = {
  scope: 'all',
  stories: [1, 2, 3, 4, 5, 6, 7].map((n) => entry(String(n))),
  episodes: [],
  videos: [],
  books: [],
  feeds: [feed('1', 'Quanta')],
  folders: [folder('1', 'Science')],
  found: [{ url: 'https://new.test/feed', title: 'New' }],
  host: { host: 'new.test', url: 'https://new.test/' },
};

describe('scopes', () => {
  it('steps round in both directions', () => {
    expect(stepScope('all', 1)).toBe('stories');
    expect(stepScope('books', 1)).toBe('all');
    expect(stepScope('all', -1)).toBe('books');
    expect(stepScope('feeds', 1)).toBe('episodes');
    expect(stepScope('episodes', 1)).toBe('videos');
    expect(stepScope('videos', 1)).toBe('books');
  });

  it('lists the scopes in the order of the tabs', () => {
    expect(SCOPES.map((s) => s.id)).toEqual(['all', 'stories', 'feeds', 'episodes', 'videos', 'books']);
  });

  it('counts from the server totals and the local feed rows', () => {
    expect(scopeCounts({ storiesTotal: 19, booksTotal: 1, feedRowCount: feedRowCount(base) })).toEqual({
      stories: 19,
      feeds: 4,
      episodes: 0,
      videos: 0,
      books: 1,
    });
    expect(scopeCounts({ storiesTotal: 0, booksTotal: 0, feedRowCount: 0, episodesTotal: 12, videosTotal: 3 })).toMatchObject({ episodes: 12, videos: 3 });
  });
});

describe('groups', () => {
  it('shows a few stories, the feeds and the actions under Everything', () => {
    const groups = buildGroups(base);
    expect(groups.map((g) => g.id)).toEqual(['stories', 'feeds', 'actions']);
    expect(groups[0].rows).toHaveLength(5);
    const actions = groups[2].rows;
    expect(actions.map((r) => (r.kind === 'action' ? [r.action, r.count] : null))).toEqual([
      ['mark-read', 7],
      ['listen', 7],
    ]);
  });

  it('shows every story under Stories and none of the other groups', () => {
    const groups = buildGroups({ ...base, scope: 'stories' });
    expect(groups.map((g) => g.id)).toEqual(['stories', 'actions']);
    expect(groups[0].rows).toHaveLength(7);
  });

  it('offers no actions without stories, and puts the address first under Feeds', () => {
    const groups = buildGroups({ ...base, scope: 'feeds', stories: [] });
    expect(groups.map((g) => g.id)).toEqual(['feeds']);
    expect(flatRows(groups).map((r) => r.kind)).toEqual(['host', 'found', 'folder', 'feed']);
  });
});

describe('episodes and videos', () => {
  const withMedia: SearchInputs = { ...base, episodes: [10, 11, 12, 13, 14].map((n) => entry(String(n))), videos: [20, 21].map((n) => entry(String(n))) };

  it('shows a few of each under Everything, after the feeds', () => {
    const groups = buildGroups(withMedia);
    expect(groups.map((g) => g.id)).toEqual(['stories', 'feeds', 'episodes', 'videos', 'actions']);
    expect(groups[2].rows).toHaveLength(3);
    expect(groups[3].rows.map((r) => r.kind)).toEqual(['video', 'video']);
  });

  it('shows every episode under Episodes and nothing else', () => {
    const groups = buildGroups({ ...withMedia, scope: 'episodes' });
    expect(groups.map((g) => g.id)).toEqual(['episodes']);
    expect(groups[0].rows).toHaveLength(5);
    expect(groups[0].rows.every((r) => r.kind === 'episode')).toBe(true);
  });

  it('shows only videos under Videos, and no actions', () => {
    const groups = buildGroups({ ...withMedia, scope: 'videos' });
    expect(groups.map((g) => g.id)).toEqual(['videos']);
  });

  it('opens the original address of an episode', () => {
    const [row] = flatRows(buildGroups({ ...withMedia, scope: 'episodes' }));
    expect(originalUrl(row)).toBe('https://x.test/10');
  });
});

describe('matchFeedsAndFolders', () => {
  it('needs every word, in the title or the address', () => {
    const feeds = [feed('1', 'Quanta'), feed('2', 'Quartz')];
    expect(matchFeedsAndFolders(['qua'], feeds, []).feeds).toHaveLength(2);
    expect(matchFeedsAndFolders(['quanta', 'test'], feeds, []).feeds.map((f) => f.id)).toEqual(['1']);
    expect(matchFeedsAndFolders(['sci'], feeds, [folder('1', 'Science')]).folders).toHaveLength(1);
    expect(matchFeedsAndFolders([], feeds, [])).toEqual({ feeds: [], folders: [] });
  });
});

describe('the Search YouTube row', () => {
  const none = { stories: [], episodes: [], videos: [], books: [], feeds: [], folders: [], found: [], host: null };
  it('offers one row in Everything and Videos when something is typed, and none otherwise', () => {
    const rows = (scope: 'all' | 'videos' | 'stories', query?: string) => buildGroups({ ...none, scope, query }).flatMap((g) => g.rows);
    expect(rows('all', 'lathe')).toEqual([{ kind: 'youtube', key: 'youtube-search', query: 'lathe' }]);
    expect(rows('videos', ' lathe ')[0]).toMatchObject({ query: 'lathe' });
    expect(rows('stories', 'lathe')).toEqual([]);
    expect(rows('all', '  ')).toEqual([]);
  });
});

describe('ranking and caps', () => {
  it('puts title matches before body matches and keeps the order within each', () => {
    const hits = [{ title: 'Proof in Lean' }, { title: 'GitHub Copilot review' }, { title: 'sqlite-utils' }, { title: 'On GitHub' }];
    expect(rankByTitle(hits, ['github']).map((h) => h.title)).toEqual(['GitHub Copilot review', 'On GitHub', 'Proof in Lean', 'sqlite-utils']);
    expect(rankByTitle(hits, [])).toBe(hits);
  });
  it('knows when the title shows no typed word', () => {
    expect(titleLacksTerms('Proof in Lean', ['github'])).toBe(true);
    expect(titleLacksTerms('On GitHub', ['github'])).toBe(false);
  });
  it('says how many more episodes Everything left out, and the tab shows them all', () => {
    const episodes = [1, 2, 3, 4, 5].map((n) => entry(`e${n}`));
    const everything = buildGroups({ ...base, episodes, totals: { stories: 7, episodes: 941, videos: 0 } });
    const rows = everything.find((g) => g.id === 'episodes')?.rows ?? [];
    expect(rows.slice(0, 3).every((r) => r.kind === 'episode')).toBe(true);
    expect(rows[3]).toMatchObject({ kind: 'more', scope: 'episodes', label: '938 more episodes' });
    const tab = buildGroups({ ...base, scope: 'episodes', episodes, totals: { stories: 7, episodes: 941, videos: 0 } });
    expect(tab[0].rows.some((r) => r.kind === 'more')).toBe(false);
  });
});
