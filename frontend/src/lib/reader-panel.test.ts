import { describe, expect, it } from 'vitest';
import type { HNComment, RedditComment } from '@/api/comments';
import { countWords, formatPublished, fullTextLabel, nextPanel, pageChoices, pageChoicesNote, percentToPx, pxToPercent, selectTopComment, snapLineHeight, snapSizePx, snapWidth, storyPanelTitle } from './reader-panel';

const hn = (id: number, by: string, text: string): HNComment => ({ id, by, time: 0, text, parent: 0, depth: 0 });
const reddit = (id: string, author: string, score: number): RedditComment => ({
  id, author, body: id, body_html: `<p>${id}</p>`, created_utc: 0, score, depth: 0, is_submitter: false, permalink: '',
});

describe('size slider', () => {
  it('maps the stored percent to whole px over an 18 px base', () => {
    expect(percentToPx(100)).toBe(18);
    expect(percentToPx(110)).toBe(20);
    expect(percentToPx(150)).toBe(27);
  });

  it('round-trips every px step through the stored percent', () => {
    for (let px = 14; px <= 28; px += 1) expect(percentToPx(pxToPercent(px))).toBe(px);
  });

  it('snaps to whole px inside 14 to 28', () => {
    expect(snapSizePx(10)).toBe(14);
    expect(snapSizePx(19.4)).toBe(19);
    expect(snapSizePx(40)).toBe(28);
  });

  it('snaps line height to .05 and width to 40 inside their ranges', () => {
    expect(snapLineHeight(1.77)).toBe(1.75);
    expect(snapLineHeight(0.5)).toBe(1.4);
    expect(snapLineHeight(3)).toBe(2.2);
    expect(snapWidth(650)).toBe(640);
    expect(snapWidth(100)).toBe(480);
    expect(snapWidth(2000)).toBe(960);
  });
});

describe('page colours', () => {
  it('offers the five pages in light', () => {
    expect(pageChoices({ appIsDark: false, einkMode: false })).toEqual(['light', 'paper', 'sepia', 'sage', 'dusk']);
  });

  it('adds Slate, Dark and Black only when the app is dark', () => {
    const dark = pageChoices({ appIsDark: true, einkMode: false });
    expect(dark).toEqual(expect.arrayContaining(['slate', 'dark', 'black']));
    expect(pageChoices({ appIsDark: false, einkMode: false })).not.toContain('dark');
  });

  it('offers only the e-ink pages under e-ink', () => {
    expect(pageChoices({ appIsDark: false, einkMode: true })).toEqual(['eink', 'eink-dark']);
    expect(pageChoices({ appIsDark: true, einkMode: true })).toEqual(['eink', 'eink-dark']);
  });
});

describe('page colours note', () => {
  it('says why some pages are not offered, and nothing when all are', () => {
    expect(pageChoicesNote({ appIsDark: false, einkMode: false })).toContain('when the app is dark');
    expect(pageChoicesNote({ appIsDark: false, einkMode: true })).toContain('two pages');
    expect(pageChoicesNote({ appIsDark: true, einkMode: false })).toBeUndefined();
  });
});

describe('top comment', () => {
  it('takes the first Hacker News comment and shows no points', () => {
    expect(selectTopComment('hn', [hn(1, 'ann', 'first'), hn(2, 'bob', 'second')], [])).toEqual({ source: 'hn', author: 'ann', html: 'first', points: null });
  });

  it('skips empty Hacker News comments', () => {
    expect(selectTopComment('hn', [hn(1, 'ann', ''), hn(2, 'bob', 'second')], [])?.author).toBe('bob');
  });

  it('takes the highest scored Reddit comment with its points', () => {
    const top = selectTopComment('reddit', [], [reddit('a', 'x', 4), reddit('b', 'y', 90), reddit('c', 'z', 12)]);
    expect(top).toMatchObject({ source: 'reddit', author: 'y', points: 90 });
  });

  it('is null without comments or a source', () => {
    expect(selectTopComment('hn', [], [])).toBeNull();
    expect(selectTopComment(null, [hn(1, 'a', 't')], [])).toBeNull();
  });
});

describe('details', () => {
  const now = new Date(2026, 5, 15, 12, 0);

  it('words the published time relative to today', () => {
    expect(formatPublished(new Date(2026, 5, 15, 9, 12).toISOString(), now)).toBe('Today, 09:12');
    expect(formatPublished(new Date(2026, 5, 14, 18, 40).toISOString(), now)).toBe('Yesterday, 18:40');
    expect(formatPublished(new Date(2026, 2, 12, 7, 5).toISOString(), now)).toBe('12 Mar 2026, 07:05');
    expect(formatPublished('not a date', now)).toBe('');
  });

  it('counts words', () => {
    expect(countWords('  one two\nthree ')).toBe(3);
    expect(countWords('   ')).toBe(0);
  });

  it('says how the full text got here', () => {
    expect(fullTextLabel('always', false)).toBe('Fetched when syncing');
    expect(fullTextLabel('on_demand', true)).toBe('Fetched on open');
    expect(fullTextLabel('rss_only', false)).toBe('Feed text only');
    expect(fullTextLabel(undefined, true)).toBe('Fetched in reader view');
  });
});

describe('the two panels', () => {
  const settings = { kind: 'settings', focus: null } as const;
  const story = { kind: 'story', focus: null } as const;
  const discussion = { kind: 'story', focus: 'discussion' } as const;

  it('opens a panel when none is open and switches between the two', () => {
    expect(nextPanel(null, settings)).toEqual(settings);
    expect(nextPanel(settings, discussion)).toEqual(discussion);
    expect(nextPanel(discussion, settings)).toEqual(settings);
  });
  it('closes the panel that was asked for again', () => {
    expect(nextPanel(settings, settings)).toBeNull();
    expect(nextPanel(discussion, story)).toBeNull();
    expect(nextPanel(discussion, discussion)).toBeNull();
  });
  it('moves the story panel to the discussion instead of closing it', () => {
    expect(nextPanel(story, discussion)).toEqual(discussion);
  });
  it('titles the story panel Discussion only when opened from Discussion', () => {
    expect(storyPanelTitle('discussion')).toBe('Discussion');
    expect(storyPanelTitle(null)).toBe('Story');
  });
});
