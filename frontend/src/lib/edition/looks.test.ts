import { describe, expect, it } from 'vitest';
import { canFill, duoLook, leadLook, mosaicLook, stripLook } from './looks';
import type { StoryCard } from './types';

const card = (over: Partial<StoryCard> = {}): StoryCard => ({
  id: Math.random().toString(36).slice(2),
  feedId: 'f',
  feedTitle: 'BBC News',
  folderId: null,
  title: 'Eritrea threatens UK over visa ban',
  excerpt: 'The Eritrean government has accused the Home Secretary.',
  picture: 'https://ichef.bbci.co.uk/ace/standard/976/a.jpg',
  strongPicture: true,
  minutes: 1,
  publishedAt: '2026-12-11T05:00:00Z',
  url: 'https://www.bbc.co.uk/news/a',
  quote: null,
  ...over,
});

describe('canFill', () => {
  it('fills a strong photo under a short headline', () => {
    expect(canFill(card(), 'lead')).toBe(true);
    expect(canFill(card(), 'tile')).toBe(true);
  });
  it('never fills a screenshot or a PNG', () => {
    expect(canFill(card({ picture: 'https://platform.theverge.com/uploads/Screenshot-2026-12-11-at-1.jpg' }), 'lead')).toBe(false);
    expect(canFill(card({ picture: 'https://cdn.example.com/smart-cam.png' }), 'lead')).toBe(false);
  });
  it('needs a strong picture', () => {
    expect(canFill(card({ strongPicture: false }), 'lead')).toBe(false);
    expect(canFill(card({ picture: null }), 'lead')).toBe(false);
  });
  it('keeps a long headline off a half-width tile', () => {
    const long = card({ title: 'myQ revises terms of service after seeking “irrevocable” rights to users’ footage' });
    expect(canFill(long, 'tile')).toBe(false);
    expect(canFill(long, 'lead')).toBe(true);
  });
});

describe('page looks', () => {
  it('fills a Mosaic whose lead and three tiles can be filled', () => {
    expect(mosaicLook([card(), card(), card(), card(), card({ picture: 'x.png' })])).toBe('filled');
    expect(mosaicLook([card(), card(), card(), card({ picture: 'x.png' }), card({ picture: 'y.png' })])).toBe('card');
    expect(mosaicLook([card({ strongPicture: false }), card(), card(), card(), card()])).toBe('card');
  });
  it('fills a Duo only when both stories can be filled', () => {
    expect(duoLook([card(), card()])).toBe('filled');
    expect(duoLook([card(), card({ picture: null })])).toBe('card');
  });
  it('fills a lead that can be filled', () => {
    expect(leadLook(card())).toBe('filled');
    expect(leadLook(card({ title: 'x'.repeat(120) }))).toBe('card');
  });
  it('fills the strips only under a filled lead and when every side can be filled in two lines', () => {
    expect(stripLook(card(), [card(), card(), card()])).toBe('filled');
    expect(stripLook(card(), [card(), card({ picture: 'shot.png' })])).toBe('card');
    expect(stripLook(card(), [card(), card({ title: 'x '.repeat(40) })])).toBe('card');
    expect(stripLook(card({ strongPicture: false }), [card()])).toBe('card');
    expect(stripLook(card(), [])).toBe('card');
  });
});
