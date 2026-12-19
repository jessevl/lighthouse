import { beforeEach, describe, expect, it } from 'vitest';
import { lastArtwork, rememberArtwork, resetLastArtwork } from './lastArtwork';

describe('the last good artwork', () => {
  beforeEach(() => {
    localStorage.clear();
    resetLastArtwork();
  });
  it('keeps the address that loaded, per show', () => {
    expect(lastArtwork('a')).toBeNull();
    rememberArtwork('a', 'https://x.example/a.jpg');
    expect(lastArtwork('a')).toBe('https://x.example/a.jpg');
    resetLastArtwork();
    expect(lastArtwork('a')).toBe('https://x.example/a.jpg');
  });
  it('ignores anything that is not an address', () => {
    rememberArtwork('a', 'data:image/png;base64,xx');
    expect(lastArtwork('a')).toBeNull();
  });
});
