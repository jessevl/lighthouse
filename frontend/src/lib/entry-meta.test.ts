import { describe, expect, it } from 'vitest';
import { entryPicture, formatAge } from './entry-meta';

describe('formatAge', () => {
  const now = Date.UTC(2026, 2, 14, 12, 0);
  const ago = (ms: number) => new Date(now - ms).toISOString();
  it('is short', () => {
    expect(formatAge(ago(20_000), now)).toBe('now');
    expect(formatAge(ago(5 * 60_000), now)).toBe('5m');
    expect(formatAge(ago(125 * 60_000), now)).toBe('2h');
    expect(formatAge(ago(50 * 3_600_000), now)).toBe('2d');
  });
});

describe('entryPicture', () => {
  it('prefers the story image', () => {
    expect(entryPicture({ id: '1', image_url: '/a.jpg', content: '<img src="/b.jpg">' })).toBe('/a.jpg');
  });
  it('is null with nothing to show', () => {
    expect(entryPicture({ id: '2', image_url: '', content: '<p>text</p>' })).toBeNull();
  });
});
