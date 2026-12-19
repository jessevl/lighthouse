import { describe, expect, it } from 'vitest';
import type { ResolveCandidate } from '@/types/api';
import {
  buildCreatePayload,
  cadenceText,
  candidateFromSearch,
  factsLine,
  isAppleLink,
  openable,
  parseSubreddit,
  primaryLabel,
  OPML_KIND,
  scopeFor,
  tabFor,
  tabOfWay,
  type AddScope,
  wayFor,
  waysFor,
  WAYS,
  toggleStart,
  worthResolving,
  type AddForm,
} from './addModel';

const cand = (over: Partial<ResolveCandidate>): ResolveCandidate => ({
  feed_url: 'https://x.test/feed',
  title: 'X',
  kind: 'articles',
  site_url: '',
  artwork_url: '',
  description: '',
  ...over,
});
const form: AddForm = { arrival: 'new', latest: false, serial: false, folderId: '4', policy: 'always' };

describe('tabs', () => {
  it('maps the aliases', () => {
    expect(tabFor('rss')).toBe('link');
    expect(tabFor('youtube')).toBe('link');
    expect(tabFor('reddit')).toBe('link');
    expect(tabFor('podcasts')).toBe('find');
    expect(tabFor('find')).toBe('find');
    expect(tabFor('opml')).toBe('opml');
    expect(tabFor(undefined)).toBe('link');
  });
});

describe('reading the address', () => {
  it('finds subreddits', () => {
    expect(parseSubreddit('r/rust')).toBe('rust');
    expect(parseSubreddit('/r/rust/')).toBe('rust');
    expect(parseSubreddit('https://www.reddit.com/r/Rust/top/?t=week')).toBe('Rust');
    expect(parseSubreddit('rust-lang.org')).toBeNull();
  });
  it('knows when to ask', () => {
    expect(worthResolving('a')).toBe(false);
    expect(worthResolving('@workbench')).toBe(true);
    expect(worthResolving('youtube.com/@workbench')).toBe(true);
    expect(worthResolving('r/rust')).toBe(true);
  });
  it('spots Apple Podcasts links', () => {
    expect(isAppleLink('https://podcasts.apple.com/podcast/long-wave/id1')).toBe(true);
    expect(isAppleLink('podcasts.apple.com/podcast/x/id1')).toBe(true);
    expect(isAppleLink('https://example.com/podcasts.apple.com')).toBe(false);
  });
});

describe('words', () => {
  it('writes the cadence by kind', () => {
    expect(cadenceText(2, 'channel')).toBe('About 2 videos a week');
    expect(cadenceText(1, 'show')).toBe('About 1 episode a week');
    expect(cadenceText(0.5, 'show')).toBe('About one episode every two weeks');
    expect(cadenceText(21, 'articles')).toBe('About 3 stories a day');
    expect(cadenceText(undefined, 'show')).toBeNull();
  });
  it('joins the facts of a show', () => {
    expect(factsLine(cand({ kind: 'show', per_week: 2, avg_minutes: 50, episodes: 86 }))).toBe('About 2 episodes a week · about 50 min · 86 episodes');
  });
  it('says a channel leaves Shorts out', () => {
    expect(factsLine(cand({ kind: 'channel', per_week: 2 }))).toBe('About 2 videos a week · Shorts left out');
  });
  it('names the primary button', () => {
    expect(primaryLabel([])).toBe('Add');
    expect(primaryLabel([cand({ kind: 'show' })])).toBe('Add to Listen');
    expect(primaryLabel([cand({ kind: 'channel' })])).toBe('Add to Watch');
    expect(primaryLabel([cand({ title: 'Quanta' })])).toBe('Follow Quanta');
    expect(primaryLabel([cand({}), cand({ kind: 'show' })])).toBe('Add 2');
  });
});

describe('createFeed payload', () => {
  it('sends an article to its folder with the full text choice', () => {
    expect(buildCreatePayload(cand({}), form)).toEqual({ feed_url: 'https://x.test/feed', kind: 'articles', category_id: '4', content_fetch_policy: 'always' });
    expect(buildCreatePayload(cand({}), { ...form, folderId: null })).not.toHaveProperty('category_id');
  });
  it('sends a show with its arrival and no start by default', () => {
    expect(buildCreatePayload(cand({ kind: 'show' }), { ...form, arrival: 'up_next' })).toEqual({
      feed_url: 'https://x.test/feed',
      kind: 'show',
      media: { arrival: 'up_next' },
      start: 'none',
    });
  });
  it('starts a show at the latest episode', () => {
    expect(buildCreatePayload(cand({ kind: 'show' }), { ...form, latest: true }).start).toBe('latest');
  });
  it('plays a serial oldest first from episode 1', () => {
    const p = buildCreatePayload(cand({ kind: 'show' }), { ...form, serial: true });
    expect(p.start).toBe('oldest');
    expect(p.media).toEqual({ arrival: 'new', play_order: 'oldest' });
  });
  it('sends a channel with arrival only', () => {
    expect(buildCreatePayload(cand({ kind: 'channel' }), { ...form, arrival: 'library', latest: true })).toEqual({
      feed_url: 'https://x.test/feed',
      kind: 'channel',
      media: { arrival: 'library' },
      start: 'none',
    });
  });
  it('keeps the two start choices exclusive', () => {
    const a = toggleStart(form, 'latest');
    expect(a).toMatchObject({ latest: true, serial: false });
    expect(toggleStart(a, 'serial')).toMatchObject({ latest: false, serial: true });
    expect(toggleStart(a, 'latest').latest).toBe(false);
  });
});

describe('Find a show and opening', () => {
  it('turns a search result into a show candidate', () => {
    const c = candidateFromSearch({ title: 'Long Wave', author: 'LW', feed_url: 'u', artwork_url: '', genre: 'History', episodes: 86, subscribed_feed_id: '3' });
    expect(c).toMatchObject({ kind: 'show', description: 'LW · History', episodes: 86, subscribed_feed_id: '3' });
  });
  it('offers to open only a single added show or channel', () => {
    const show = cand({ kind: 'show', title: 'Long Wave' });
    expect(openable([{ candidate: show, feedId: '9' }])).toEqual({ kind: 'show', feedId: '9', title: 'Long Wave' });
    expect(openable([{ candidate: cand({}), feedId: '1' }])).toBeNull();
    expect(openable([{ candidate: show, feedId: '9' }, { candidate: cand({ kind: 'channel' }), feedId: '10' }])).toBeNull();
  });
});

describe('the ways in', () => {
  it('maps every tab name to the way it opens on', () => {
    expect(wayFor(undefined)).toBe('website');
    expect(wayFor('link')).toBe('website');
    expect(wayFor('rss')).toBe('website');
    expect(wayFor('find')).toBe('podcast');
    expect(wayFor('podcasts')).toBe('podcast');
    expect(wayFor('youtube')).toBe('youtube');
    expect(wayFor('reddit')).toBe('subreddit');
    expect(wayFor('opml')).toBe('opml');
  });

  it('opens the pane of its alias', () => {
    for (const name of ['link', 'find', 'opml', 'rss', 'youtube', 'reddit', 'podcasts'] as const) {
      expect(WAYS.find((w) => w.id === wayFor(name))?.tab, name).toBe(tabFor(name));
    }
  });

  it('offers the book only where Books is on, and it opens no pane', () => {
    expect(waysFor(true).map((w) => w.id)).toEqual(['website', 'opml', 'podcast', 'youtube', 'subreddit', 'book']);
    expect(waysFor(false).map((w) => w.id)).not.toContain('book');
    expect(WAYS.find((w) => w.id === 'book')?.tab).toBeNull();
  });

  it('puts the scope’s own way first and the OPML file second, so both are in view', () => {
    expect(waysFor(true, 'listen').map((w) => w.id)).toEqual(['podcast', 'opml', 'website', 'youtube', 'subreddit', 'book']);
    expect(waysFor(false, 'watch').map((w) => w.id)).toEqual(['youtube', 'opml', 'website', 'podcast', 'subreddit']);
  });

  it('opens plainly on the scope’s own way, and on the asked way otherwise', () => {
    expect(wayFor('link', 'listen')).toBe('podcast');
    expect(wayFor(undefined, 'watch')).toBe('youtube');
    expect(wayFor('opml', 'listen')).toBe('opml');
    expect(wayFor('rss', 'watch')).toBe('website');
    expect(tabOfWay('podcast')).toBe('find');
    expect(tabOfWay('youtube')).toBe('link');
    expect(tabOfWay('book')).toBe('link');
  });

  it('imports OPML as articles in Feeds, shows in Listen and channels in Watch, and says so on the card', () => {
    expect(OPML_KIND).toEqual({ feeds: 'articles', listen: 'show', watch: 'channel' });
    const line = (scope: AddScope) => waysFor(true, scope).find((w) => w.id === 'opml')?.line;
    expect(line('feeds')).toBe('Bring your feeds from another reader');
    expect(line('listen')).toBe('Bring your shows from another podcast app');
    expect(line('watch')).toBe('Bring your channels from another app');
  });

  it('scopes the dialog to Listen and Watch, and to Feeds from every other view', () => {
    expect(scopeFor('listen')).toBe('listen');
    expect(scopeFor('watch')).toBe('watch');
    for (const view of ['all', 'feeds', 'today', 'readlater', 'books', undefined]) expect(scopeFor(view)).toBe('feeds');
  });

  it('hints the address field for a YouTube channel and a subreddit', () => {
    expect(WAYS.find((w) => w.id === 'youtube')?.placeholder).toBe('Paste a YouTube channel, playlist or video link');
    expect(WAYS.find((w) => w.id === 'subreddit')?.placeholder).toBe('r/name');
  });
});
