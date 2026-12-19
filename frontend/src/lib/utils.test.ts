import { describe, expect, it } from 'vitest';
import { excerptText, extractDomain, formatDuration, formatReadingTime, removeFirstImageFromContent, shortDate, stripHtml, truncate } from './utils';

describe('formatReadingTime', () => {
  it('handles under a minute, one minute and many', () => {
    expect(formatReadingTime(0)).toBe('< 1 min');
    expect(formatReadingTime(1)).toBe('1 min');
    expect(formatReadingTime(7)).toBe('7 min');
  });
});

describe('formatDuration', () => {
  it('formats minutes and hours', () => {
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3725)).toBe('1:02:05');
  });
});

describe('extractDomain', () => {
  it('strips www and falls back to the input', () => {
    expect(extractDomain('https://www.example.com/a/b')).toBe('example.com');
    expect(extractDomain('not a url')).toBe('not a url');
  });
});

describe('truncate', () => {
  it('only truncates long text', () => {
    expect(truncate('short', 10)).toBe('short');
    expect(truncate('hello world', 5)).toBe('hello…');
  });
});

describe('stripHtml between blocks', () => {
  it('keeps a space where one block ends and the next begins', () => {
    expect(stripHtml('<p>From 1h ago</p><p>Hegseth and team</p>')).toBe('From 1h ago Hegseth and team');
    expect(stripHtml('one<br>two<br/>three')).toBe('one two three');
    expect(stripHtml('<ul><li>a</li><li>b</li></ul>')).toBe('a b');
    expect(stripHtml('<p>in<em>line</em> stays</p>')).toBe('inline stays');
  });
});

describe('shortDate', () => {
  it('writes day and month, and the year only outside this one', () => {
    const now = new Date(2026, 10, 11);
    expect(shortDate(new Date(2026, 6, 10), now)).toBe('10 Jul');
    expect(shortDate(new Date(2025, 6, 10), now)).toBe('10 Jul 2025');
  });
});

describe('removeFirstImageFromContent', () => {
  const cover = 'https://i0.wp.com/site.example/uploads/family_1955.jpg?resize=680%2C453&#038;ssl=1';
  it('drops the cover even when another picture comes first', () => {
    const html = '<p><img src="https://i0.wp.com/site.example/uploads/jacket.jpg?fit=201"></p><p>Text</p><figure><img src="https://i0.wp.com/site.example/uploads/family_1955.jpg?resize=680%2C453&amp;ssl=1"><figcaption>c</figcaption></figure>';
    const out = removeFirstImageFromContent(html, cover);
    expect(out).toContain('jacket.jpg');
    expect(out).not.toContain('family_1955');
    expect(out).not.toContain('<figure');
  });
  it('leaves the content alone when the cover is not in it', () => {
    const html = '<p><img src="https://x.example/other.jpg"></p>';
    expect(removeFirstImageFromContent(html, cover)).toBe(html);
  });
});

describe('excerptText', () => {
  it('leaves out the Hacker News feed lines', () => {
    const html = '<p>Article URL: <a href="https://x.test/a">https://x.test/a</a></p><p>Comments URL: <a href="https://news.ycombinator.com/item?id=1">https://news.ycombinator.com/item?id=1</a></p><p>Points: 12</p><p># Comments: 3</p>';
    expect(excerptText(html)).toBe('');
    expect(excerptText('<p>A real summary.</p>' + html)).toBe('A real summary.');
  });
});
