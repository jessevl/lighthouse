import { describe, expect, it } from 'vitest';
import { listMeta, siteOf } from './links';
import type { StoryCard } from './types';

const card = (over: Partial<StoryCard> = {}): StoryCard => ({
  id: '1',
  feedId: 'f',
  feedTitle: 'Hacker News: Front Page',
  folderId: null,
  title: 'A title',
  excerpt: '',
  picture: null,
  strongPicture: false,
  minutes: 1,
  publishedAt: '2026-12-11T05:00:00Z',
  url: 'https://www.news.example/insights/safer-roads.html',
  quote: null,
  ...over,
});

describe('siteOf', () => {
  it('drops www', () => {
    expect(siteOf('https://www.news.example/x')).toBe('news.example');
    expect(siteOf('nope')).toBeNull();
  });
});

describe('listMeta', () => {
  it('names the site with points and comments for a Hacker News story', () => {
    expect(listMeta(card({ points: 77, comments: 40 }))).toEqual({ line: 'news.example · 77 points · 40 comments', excerpt: '' });
  });
  it('says 1 point and 1 comment', () => {
    expect(listMeta(card({ points: 1, comments: 1 })).line).toBe('news.example · 1 point · 1 comment');
  });
  it('names the site and shows no excerpt for a Lobsters story', () => {
    expect(listMeta(card({ feedTitle: 'Lobsters', excerpt: 'Comments' }))).toEqual({ line: 'news.example', excerpt: '' });
  });
  it('gives any other story its feed, minutes and excerpt', () => {
    expect(listMeta(card({ feedTitle: 'TechCrunch', minutes: 3, excerpt: 'Every American kid born from 2022.' }))).toEqual({ line: 'TechCrunch · 3 min', excerpt: 'Every American kid born from 2022.' });
  });
});
