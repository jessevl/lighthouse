/**
 * @file launch-params.test.ts
 * @description The manifest's shortcuts and share target: which section, which shared link.
 */
import { describe, expect, it } from 'vitest';
import { firstLink, hasLaunchParams, parseLaunch } from './launch-params';

describe('parseLaunch', () => {
  it('reads a section from the shortcuts', () => {
    expect(parseLaunch('?section=listen')).toEqual({ section: 'listen' });
    expect(parseLaunch('?section=books')).toEqual({ section: 'books' });
  });

  it('ignores an unknown section and an empty query', () => {
    expect(parseLaunch('?section=magazines')).toEqual({});
    expect(parseLaunch('')).toEqual({});
  });

  it('takes a shared link from url, else from text, else from title', () => {
    expect(parseLaunch('?url=https%3A%2F%2Fexample.com%2Ffeed&text=x').sharedUrl).toBe('https://example.com/feed');
    expect(parseLaunch('?title=A%20post&text=Read%20this%3A%20https%3A%2F%2Fblog.example%2Fpost%2F1.').sharedUrl).toBe('https://blog.example/post/1');
    expect(parseLaunch('?title=https%3A%2F%2Fexample.org').sharedUrl).toBe('https://example.org/');
  });

  it('shares nothing when there is no http(s) link', () => {
    expect(parseLaunch('?text=just%20words').sharedUrl).toBeUndefined();
    expect(parseLaunch('?url=javascript%3Aalert(1)').sharedUrl).toBeUndefined();
  });
});

describe('the bookmarklet', () => {
  it('reads save= as an address to keep, and nothing else', () => {
    expect(parseLaunch('?save=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1')).toEqual({ saveUrl: 'https://example.com/a?b=1' });
    expect(parseLaunch('?save=javascript%3Aalert(1)')).toEqual({});
    expect(hasLaunchParams('?save=x')).toBe(true);
  });
});

describe('firstLink', () => {
  it('drops trailing punctuation', () => {
    expect(firstLink('(see https://example.com/a).')).toBe('https://example.com/a');
  });
});

describe('hasLaunchParams', () => {
  it('only for the keys it reads', () => {
    expect(hasLaunchParams('?section=today')).toBe(true);
    expect(hasLaunchParams('?text=hi')).toBe(true);
    expect(hasLaunchParams('?edition')).toBe(false);
    expect(hasLaunchParams('')).toBe(false);
  });
});
