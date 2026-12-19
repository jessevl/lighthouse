/**
 * @file serverStatus.test.ts
 * @description Tests how a typed address is read.
 * Used by: Vitest.
 */
import { describe, expect, it } from 'vitest';
import { parseServerInput } from './serverStatus';

describe('parseServerInput', () => {
  it('reads empty as this origin', () => {
    expect(parseServerInput('  ')).toEqual({ url: '' });
  });

  it('adds http:// to a bare host and keeps a full URL', () => {
    expect(parseServerInput('news.home.lan:3011/')).toEqual({ url: 'http://news.home.lan:3011' });
    expect(parseServerInput('https://lh.example.com/v1')).toEqual({ url: 'https://lh.example.com' });
  });

  it('returns the validation message instead of throwing', () => {
    expect(parseServerInput('ftp://a.example.com')).toEqual({ error: 'Server URL must use http or https' });
    expect(parseServerInput('http://')).toHaveProperty('error');
  });
});
