import { describe, expect, it } from 'vitest';
import type { Feed } from '@/types/api';
import { classifyFeedHealth, countProblems, describeFeedError, formatAgo, formatNextIn, formatPerWeek, parseServerDate, sortProblemsFirst } from './feed-health';

const NOW = Date.parse('2026-03-14T09:00:00Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

function feed(over: Partial<Feed> & { id?: string; title?: string }): Feed {
  return {
    id: '1',
    title: 'Feed',
    parsing_error_count: 0,
    disabled: false,
    last_entry_at: ago(1),
    ...over,
  } as Feed;
}

describe('classifyFeedHealth', () => {
  it('is Fine for a feed with a story from today', () => {
    expect(classifyFeedHealth(feed({}), NOW).state).toBe('fine');
  });

  it('is Slow from 7 days up to 29', () => {
    expect(classifyFeedHealth(feed({ last_entry_at: ago(6) }), NOW).state).toBe('fine');
    expect(classifyFeedHealth(feed({ last_entry_at: ago(7) }), NOW).state).toBe('slow');
    expect(classifyFeedHealth(feed({ last_entry_at: ago(29) }), NOW).state).toBe('slow');
  });

  it('is Quiet at 30 days, and when there never was a story', () => {
    expect(classifyFeedHealth(feed({ last_entry_at: ago(30) }), NOW).state).toBe('quiet');
    expect(classifyFeedHealth(feed({ last_entry_at: ago(120) }), NOW).state).toBe('quiet');
    expect(classifyFeedHealth(feed({ last_entry_at: null }), NOW).state).toBe('quiet');
  });

  it('is Failing when fetches error, with the days from failing_since', () => {
    const health = classifyFeedHealth(feed({ parsing_error_count: 3, failing_since: '2026-02-23 09:00:00' }), NOW);
    expect(health.state).toBe('failing');
    expect(health.failingDays).toBe(19);
  });

  it('Failing outranks Quiet and Slow', () => {
    expect(classifyFeedHealth(feed({ parsing_error_count: 1, last_entry_at: ago(200) }), NOW).state).toBe('failing');
  });

  it('is Paused when updates are off, whatever else is wrong', () => {
    expect(classifyFeedHealth(feed({ disabled: true, parsing_error_count: 4, last_entry_at: null }), NOW).state).toBe('paused');
  });

  it('treats a server that does not report the last story as Fine', () => {
    expect(classifyFeedHealth(feed({ last_entry_at: undefined }), NOW).state).toBe('fine');
  });
});

describe('countProblems and sorting', () => {
  const feeds = [
    feed({ id: '1', title: 'Fine one' }),
    feed({ id: '2', title: 'Quiet one', last_entry_at: ago(100) }),
    feed({ id: '3', title: 'Failing one', parsing_error_count: 2 }),
    feed({ id: '4', title: 'Slow one', last_entry_at: ago(10) }),
    feed({ id: '5', title: 'Paused one', disabled: true, last_entry_at: ago(300) }),
  ];

  it('counts Failing and Quiet only', () => {
    expect(countProblems(feeds, NOW)).toBe(2);
  });

  it('puts Failing first, then Quiet, then the rest by name', () => {
    expect(sortProblemsFirst(feeds, NOW).map((f) => f.title)).toEqual(['Failing one', 'Quiet one', 'Fine one', 'Paused one', 'Slow one']);
  });
});

describe('time words', () => {
  it('reads server datetimes as UTC', () => {
    expect(parseServerDate('2026-03-14 09:00:00')).toBe(NOW);
    expect(parseServerDate('2026-03-14T09:00:00.000Z')).toBe(NOW);
    expect(parseServerDate('')).toBeNull();
  });

  it('formats how long ago a story was', () => {
    expect(formatAgo(new Date(NOW - 7 * 60_000).toISOString(), NOW)).toBe('7 min ago');
    expect(formatAgo(new Date(NOW - 2 * 3_600_000).toISOString(), NOW)).toBe('2h ago');
    expect(formatAgo(ago(19), NOW)).toBe('19 days ago');
    expect(formatAgo(ago(125), NOW)).toBe('4 months ago');
    expect(formatAgo(null, NOW)).toBe('No stories yet');
  });

  it('formats the next check', () => {
    expect(formatNextIn('2026-03-14 09:54:00', NOW)).toBe('next in 54 min');
    expect(formatNextIn('2026-03-14 08:00:00', NOW)).toBe('next check is due');
  });

  it('says how often a feed posts', () => {
    expect(formatPerWeek(5.2)).toBe('about 5 a week');
    expect(formatPerWeek(0.3)).toBe('less than one a week');
    expect(formatPerWeek(0)).toBeNull();
    expect(formatPerWeek(undefined)).toBeNull();
  });
});

describe('describeFeedError', () => {
  it('names the status and the path', () => {
    expect(describeFeedError('HTTP 404: Not Found', 'https://longreads.com/feed')).toEqual({ text: 'The server answers 404 at /feed.', moved: true });
  });

  it('does not suggest a move for a server error', () => {
    expect(describeFeedError('HTTP 503: Service Unavailable', 'https://x.example/').moved).toBe(false);
  });

  it('puts timeouts and unknown hosts in words', () => {
    expect(describeFeedError('Request timed out').text).toBe('The server took too long to answer.');
    expect(describeFeedError('getaddrinfo ENOTFOUND x.example').text).toBe('The address could not be found.');
    expect(describeFeedError('').text).toBe('The last check failed.');
  });
});
